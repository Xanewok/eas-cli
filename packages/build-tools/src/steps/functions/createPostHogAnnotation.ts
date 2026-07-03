import { bunyan } from '@expo/logger';
import { BuildFunction, BuildStepInput, BuildStepInputValueTypeName } from '@expo/steps';
import fetch, { Response } from 'node-fetch';

import {
  MISSING_POSTHOG_API_TARGET_MESSAGE,
  failOrIgnore,
  postHogAuthHeaders,
  readPostHogErrorAsync,
  resolvePostHogApiTarget,
} from '../utils/posthog';

export function createPostHogAnnotationFunction(): BuildFunction {
  return new BuildFunction({
    namespace: 'eas',
    id: 'posthog_annotation',
    name: 'Create a PostHog annotation',
    __metricsId: 'eas/posthog_annotation',
    inputProviders: [
      BuildStepInput.createProvider({
        id: 'content',
        allowedValueTypeName: BuildStepInputValueTypeName.STRING,
        required: true,
      }),
      BuildStepInput.createProvider({
        id: 'date_marker',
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

      const target = resolvePostHogApiTarget({
        apiKeyOverride: inputs.api_key.value as string | undefined,
        projectIdOverride: inputs.project_id.value as string | undefined,
        env,
      });
      if (!target) {
        failOrIgnore({ logger, ignoreError, message: MISSING_POSTHOG_API_TARGET_MESSAGE });
        return;
      }

      await createPostHogAnnotationAsync({
        logger,
        ...target,
        content: inputs.content.value as string,
        dateMarker: (inputs.date_marker.value as string | undefined) ?? new Date().toISOString(),
        ignoreError,
      });
    },
  });
}

async function createPostHogAnnotationAsync({
  logger,
  host,
  apiKey,
  projectId,
  content,
  dateMarker,
  ignoreError,
}: {
  logger: bunyan;
  host: string;
  apiKey: string;
  projectId: string;
  content: string;
  dateMarker: string;
  ignoreError: boolean;
}): Promise<void> {
  logger.info(`Creating PostHog annotation "${content}"`);

  let response: Response;
  try {
    response = await fetch(`${host}/api/projects/${encodeURIComponent(projectId)}/annotations/`, {
      method: 'POST',
      headers: postHogAuthHeaders(apiKey),
      body: JSON.stringify({ content, date_marker: dateMarker }),
    });
  } catch (error) {
    failOrIgnore({
      logger,
      ignoreError,
      message: 'Creating the PostHog annotation failed.',
      err: error,
    });
    return;
  }
  if (response.status === 403) {
    throw new Error(
      'Creating the PostHog annotation was forbidden (403). The personal API key likely lacks the "annotation:write" scope.'
    );
  }
  if (!response.ok) {
    failOrIgnore({
      logger,
      ignoreError,
      message: `Creating the PostHog annotation failed with ${await readPostHogErrorAsync(response)}.`,
    });
    return;
  }

  logger.info('Created PostHog annotation');
}
