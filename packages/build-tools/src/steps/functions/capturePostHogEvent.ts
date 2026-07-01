import { bunyan } from '@expo/logger';
import { BuildFunction, BuildStepInput, BuildStepInputValueTypeName } from '@expo/steps';
import fetch, { Response } from 'node-fetch';

import { failOrIgnore, readPostHogErrorAsync, resolvePostHogTarget } from '../utils/posthog';

const SYSTEM_DISTINCT_ID = 'eas-workflow';

export function createCapturePostHogEventFunction(): BuildFunction {
  return new BuildFunction({
    namespace: 'eas',
    id: 'posthog_capture_event',
    name: 'Capture PostHog event',
    __metricsId: 'eas/posthog_capture_event',
    inputProviders: [
      BuildStepInput.createProvider({
        id: 'event',
        allowedValueTypeName: BuildStepInputValueTypeName.STRING,
        required: true,
      }),
      BuildStepInput.createProvider({
        id: 'distinct_id',
        allowedValueTypeName: BuildStepInputValueTypeName.STRING,
        required: false,
      }),
      BuildStepInput.createProvider({
        id: 'properties',
        allowedValueTypeName: BuildStepInputValueTypeName.JSON,
        required: false,
      }),
      BuildStepInput.createProvider({
        id: 'api_key',
        allowedValueTypeName: BuildStepInputValueTypeName.STRING,
        required: false,
      }),
      BuildStepInput.createProvider({
        id: 'host',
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

      const target = resolvePostHogTarget({
        apiKeyOverride: inputs.api_key.value as string | undefined,
        hostOverride: inputs.host.value as string | undefined,
        env,
      });
      if (!target) {
        failOrIgnore({
          logger,
          ignoreError,
          message:
            'PostHog API key not provided - set input "api_key" or the EXPO_PUBLIC_POSTHOG_API_KEY environment variable.',
        });
        return;
      }

      await capturePostHogEventAsync({
        logger,
        host: target.host,
        apiKey: target.apiKey,
        event: inputs.event.value as string,
        distinctId: inputs.distinct_id.value as string | undefined,
        properties: inputs.properties.value as Record<string, unknown> | undefined,
        ignoreError,
      });
    },
  });
}

async function capturePostHogEventAsync({
  logger,
  host,
  apiKey,
  event,
  distinctId,
  properties,
  ignoreError,
}: {
  logger: bunyan;
  host: string;
  apiKey: string;
  event: string;
  distinctId: string | undefined;
  properties: Record<string, unknown> | undefined;
  ignoreError: boolean;
}): Promise<void> {
  logger.info(`Sending PostHog event "${event}"`);

  let response: Response;
  try {
    response = await fetch(`${host}/i/v0/e/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        event,
        distinct_id: distinctId ?? SYSTEM_DISTINCT_ID,
        properties: eventProperties({ distinctId, properties }),
        timestamp: new Date().toISOString(),
      }),
    });
  } catch (error) {
    failOrIgnore({
      logger,
      ignoreError,
      message: `Sending PostHog event "${event}" failed.`,
      err: error,
    });
    return;
  }

  if (!response.ok) {
    failOrIgnore({
      logger,
      ignoreError,
      message: `Sending PostHog event "${event}" failed with ${await readPostHogErrorAsync(response)}.`,
    });
    return;
  }

  logger.info(`Sent PostHog event "${event}"`);
}

function eventProperties({
  distinctId,
  properties,
}: {
  distinctId: string | undefined;
  properties: Record<string, unknown> | undefined;
}): Record<string, unknown> | undefined {
  if (distinctId !== undefined) {
    return properties;
  }
  return { ...properties, $process_person_profile: false };
}
