import { bunyan } from '@expo/logger';
import { BuildFunction, BuildStepInput, BuildStepInputValueTypeName } from '@expo/steps';
import fetch, { Response } from 'node-fetch';
import { z } from 'zod';

import {
  MISSING_POSTHOG_API_TARGET_MESSAGE,
  failOrIgnore,
  postHogAuthHeaders,
  readPostHogErrorAsync,
  resolvePostHogApiTarget,
} from '../utils/posthog';

const SEARCH_LIMIT = 200;

const FeatureFlagGroupSchema = z.object({ properties: z.unknown().optional() }).passthrough();
const FeatureFlagSchema = z
  .object({
    id: z.number(),
    key: z.string(),
    filters: z
      .object({
        groups: z.array(FeatureFlagGroupSchema).optional(),
        payloads: z.record(z.string(), z.unknown()).optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();
const FlagSearchResponseSchema = z.object({ results: z.array(z.unknown()) });

type FeatureFlagGroup = z.infer<typeof FeatureFlagGroupSchema>;
type FeatureFlagFilters = NonNullable<z.infer<typeof FeatureFlagSchema>['filters']>;

function isCatchAllGroup(group: FeatureFlagGroup): boolean {
  const { properties } = group;
  return (
    properties === undefined ||
    properties === null ||
    (Array.isArray(properties) && properties.length === 0)
  );
}

export function createRolloutPostHogFlagFunction(): BuildFunction {
  return new BuildFunction({
    namespace: 'eas',
    id: 'posthog_flag_rollout',
    name: 'Roll out a PostHog feature flag',
    __metricsId: 'eas/posthog_flag_rollout',
    inputProviders: [
      BuildStepInput.createProvider({
        id: 'flag',
        allowedValueTypeName: BuildStepInputValueTypeName.STRING,
        required: true,
      }),
      BuildStepInput.createProvider({
        id: 'active',
        allowedValueTypeName: BuildStepInputValueTypeName.BOOLEAN,
        required: false,
      }),
      BuildStepInput.createProvider({
        id: 'rollout_percentage',
        allowedValueTypeName: BuildStepInputValueTypeName.NUMBER,
        required: false,
      }),
      BuildStepInput.createProvider({
        id: 'payload',
        allowedValueTypeName: BuildStepInputValueTypeName.JSON,
        required: false,
      }),
      BuildStepInput.createProvider({
        id: 'variant',
        allowedValueTypeName: BuildStepInputValueTypeName.STRING,
        required: false,
      }),
      BuildStepInput.createProvider({
        id: 'api_key',
        allowedValueTypeName: BuildStepInputValueTypeName.STRING,
        required: false,
      }),
      BuildStepInput.createProvider({
        id: 'project_id',
        allowedValueTypeName: BuildStepInputValueTypeName.STRING,
        required: false,
      }),
      BuildStepInput.createProvider({
        id: 'ignore_error',
        allowedValueTypeName: BuildStepInputValueTypeName.BOOLEAN,
        required: false,
      }),
    ],
    fn: async (stepCtx, { inputs, env }) => {
      const { logger } = stepCtx;
      const ignoreError = Boolean(inputs.ignore_error.value);

      const flagKey = inputs.flag.value as string;
      const active = inputs.active.value as boolean | undefined;
      const rolloutPercentage = inputs.rollout_percentage.value as number | undefined;
      const payload = inputs.payload.value as Record<string, unknown> | undefined;
      const variant = inputs.variant.value as string | undefined;
      if (active === undefined && rolloutPercentage === undefined && payload === undefined) {
        throw new Error(
          'You need to provide "active", "rollout_percentage", or "payload" to change the feature flag.'
        );
      }
      if (
        rolloutPercentage !== undefined &&
        (!Number.isInteger(rolloutPercentage) || rolloutPercentage < 0 || rolloutPercentage > 100)
      ) {
        throw new Error(
          `"rollout_percentage" must be an integer between 0 and 100, got ${rolloutPercentage}.`
        );
      }

      const target = resolvePostHogApiTarget({
        apiKeyOverride: inputs.api_key.value as string | undefined,
        projectIdOverride: inputs.project_id.value as string | undefined,
        env,
      });
      if (!target) {
        failOrIgnore({ logger, ignoreError, message: MISSING_POSTHOG_API_TARGET_MESSAGE });
        return;
      }

      await rolloutPostHogFlagAsync({
        logger,
        ...target,
        flagKey,
        active,
        rolloutPercentage,
        payload,
        variant,
        ignoreError,
      });
    },
  });
}

async function rolloutPostHogFlagAsync({
  logger,
  host,
  apiKey,
  projectId,
  flagKey,
  active,
  rolloutPercentage,
  payload,
  variant,
  ignoreError,
}: {
  logger: bunyan;
  host: string;
  apiKey: string;
  projectId: string;
  flagKey: string;
  active: boolean | undefined;
  rolloutPercentage: number | undefined;
  payload: Record<string, unknown> | undefined;
  variant: string | undefined;
  ignoreError: boolean;
}): Promise<void> {
  const headers = postHogAuthHeaders(apiKey);
  const flagsUrl = `${host}/api/projects/${encodeURIComponent(projectId)}/feature_flags`;

  let searchResponse: Response;
  try {
    searchResponse = await fetch(
      `${flagsUrl}/?limit=${SEARCH_LIMIT}&search=${encodeURIComponent(flagKey)}`,
      { headers }
    );
  } catch (error) {
    failOrIgnore({
      logger,
      ignoreError,
      message: `Looking up PostHog flag "${flagKey}" failed.`,
      err: error,
    });
    return;
  }
  if (searchResponse.status === 403) {
    throw new Error(
      `Looking up PostHog flag "${flagKey}" was forbidden (403). The personal API key likely lacks the "feature_flag:read" scope.`
    );
  }
  if (!searchResponse.ok) {
    failOrIgnore({
      logger,
      ignoreError,
      message: `Looking up PostHog flag "${flagKey}" failed with ${await readPostHogErrorAsync(searchResponse)}.`,
    });
    return;
  }

  let results: unknown[];
  try {
    results = FlagSearchResponseSchema.parse(await searchResponse.json()).results;
  } catch (error) {
    failOrIgnore({
      logger,
      ignoreError,
      message: `PostHog flag lookup for "${flagKey}" returned an unexpected response.`,
      err: error,
    });
    return;
  }
  const flag = results
    .flatMap(result => {
      const parsed = FeatureFlagSchema.safeParse(result);
      return parsed.success ? [parsed.data] : [];
    })
    .find(candidate => candidate.key === flagKey);
  if (!flag) {
    throw new Error(
      `No PostHog feature flag with key "${flagKey}" was found in project ${projectId}. Check the "flag" input.`
    );
  }
  const patch: Record<string, unknown> = {};
  if (active !== undefined) {
    patch.active = active;
  }
  let filters = flag.filters;
  if (rolloutPercentage !== undefined) {
    filters = buildRolloutFilters({ logger, flagKey, filters, rolloutPercentage });
  }
  if (payload !== undefined) {
    filters = {
      ...filters,
      payloads: { ...filters?.payloads, [variant ?? 'true']: JSON.stringify(payload) },
    };
  }
  if (rolloutPercentage !== undefined || payload !== undefined) {
    patch.filters = filters;
  }

  let updateResponse: Response;
  try {
    updateResponse = await fetch(`${flagsUrl}/${flag.id}/`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(patch),
    });
  } catch (error) {
    failOrIgnore({
      logger,
      ignoreError,
      message: `Updating PostHog flag "${flagKey}" failed.`,
      err: error,
    });
    return;
  }
  if (updateResponse.status === 403) {
    throw new Error(
      `Updating PostHog flag "${flagKey}" was forbidden (403). The personal API key likely lacks the "feature_flag:write" scope.`
    );
  }
  if (!updateResponse.ok) {
    failOrIgnore({
      logger,
      ignoreError,
      message: `Updating PostHog flag "${flagKey}" failed with ${await readPostHogErrorAsync(updateResponse)}.`,
    });
    return;
  }

  logger.info(`Updated PostHog feature flag "${flagKey}".`);
}

function buildRolloutFilters({
  logger,
  flagKey,
  filters,
  rolloutPercentage,
}: {
  logger: bunyan;
  flagKey: string;
  filters: FeatureFlagFilters | undefined;
  rolloutPercentage: number;
}): FeatureFlagFilters {
  const groups = filters?.groups ?? [];
  if (groups.length === 0) {
    return { ...filters, groups: [{ properties: [], rollout_percentage: rolloutPercentage }] };
  }

  const catchAllIndex = groups.findIndex(isCatchAllGroup);
  const hasCatchAll = catchAllIndex >= 0;
  const targetIndex = hasCatchAll ? catchAllIndex : 0;
  if (!hasCatchAll) {
    logger.warn(
      `Flag "${flagKey}" has no catch-all release-condition group; setting rollout_percentage on the first group, which is condition-scoped.`
    );
  } else if (groups.length > 1) {
    logger.warn(
      `Flag "${flagKey}" has ${groups.length} release-condition groups; setting rollout_percentage only on the catch-all group to preserve the others.`
    );
  }

  const groupsWithRollout = groups.map((group, index) =>
    index === targetIndex ? { ...group, rollout_percentage: rolloutPercentage } : group
  );
  return { ...filters, groups: groupsWithRollout };
}
