import { PipeMode } from '@expo/logger';
import { BuildFunction, BuildStepInput, BuildStepInputValueTypeName } from '@expo/steps';
import spawn from '@expo/turtle-spawn';

import {
  MISSING_POSTHOG_API_TARGET_MESSAGE,
  failOrIgnore,
  resolvePostHogApiTarget,
} from '../utils/posthog';

export function createUploadPostHogSourcemapsFunction(): BuildFunction {
  return new BuildFunction({
    namespace: 'eas',
    id: 'posthog_upload_sourcemaps',
    name: 'Upload source maps to PostHog',
    __metricsId: 'eas/posthog_upload_sourcemaps',
    inputProviders: [
      BuildStepInput.createProvider({
        id: 'directory',
        allowedValueTypeName: BuildStepInputValueTypeName.STRING,
        required: false,
        defaultValue: 'dist',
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

      const directory = inputs.directory.value as string;
      logger.info(`Uploading source maps from "${directory}" to PostHog`);
      try {
        await spawn(
          'npx',
          ['@posthog/cli', '--host', target.host, 'hermes', 'upload', '--directory', directory],
          {
            logger,
            // @posthog/cli writes all its logs, progress and success included, to stderr; tag them as stdout so they don't surface as build errors.
            mode: PipeMode.COMBINED_AS_STDOUT,
            cwd: stepCtx.workingDirectory,
            env: {
              ...env,
              POSTHOG_CLI_API_KEY: target.apiKey,
              POSTHOG_CLI_PROJECT_ID: target.projectId,
            },
          }
        );
      } catch (error) {
        failOrIgnore({
          logger,
          ignoreError,
          message: 'Uploading source maps to PostHog failed.',
          err: error,
        });
        return;
      }

      logger.info('Uploaded source maps to PostHog');
    },
  });
}
