import { bunyan } from '@expo/logger';
import { Response } from 'node-fetch';

export const POSTHOG_DEFAULT_HOST = 'https://us.posthog.com';

export async function readPostHogErrorAsync(response: Response): Promise<string> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return `status ${response.status}`;
  }
  if (typeof body === 'object' && body !== null) {
    const { detail } = body as Record<string, unknown>;
    if (typeof detail === 'string' && detail !== '') {
      return `status ${response.status}: ${detail}`;
    }
  }
  return `status ${response.status}: ${JSON.stringify(body)}`;
}

export function failOrIgnore({
  logger,
  ignoreError,
  message,
  err,
}: {
  logger: bunyan;
  ignoreError: boolean;
  message: string;
  err?: unknown;
}): void {
  if (!ignoreError) {
    if (err !== undefined) {
      logger.debug(err);
    }
    throw new Error(message);
  }
  if (err !== undefined) {
    logger.warn({ err }, `${message} Ignoring error.`);
  } else {
    logger.warn(`${message} Ignoring error.`);
  }
}

export function normalizePostHogHost(host: string): string {
  return host.replace(/\/+$/, '');
}

export function resolvePostHogTarget({
  apiKeyOverride,
  hostOverride,
  env,
}: {
  apiKeyOverride: string | undefined;
  hostOverride: string | undefined;
  env: Record<string, string | undefined>;
}): { apiKey: string; host: string } | undefined {
  const apiKey = apiKeyOverride ?? env.EXPO_PUBLIC_POSTHOG_API_KEY;
  if (!apiKey) {
    return undefined;
  }
  const host = normalizePostHogHost(
    hostOverride ?? env.EXPO_PUBLIC_POSTHOG_HOST ?? POSTHOG_DEFAULT_HOST
  );
  return { apiKey, host };
}

export const MISSING_POSTHOG_API_TARGET_MESSAGE =
  'PostHog personal API key or project id is missing. Re-run "eas integrations:posthog:connect" with error tracking enabled, set the POSTHOG_CLI_API_KEY and POSTHOG_CLI_PROJECT_ID environment variables on EAS, or pass the "api_key" and "project_id" inputs to this step.';

export function postHogAuthHeaders(apiKey: string): Record<string, string> {
  return { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' };
}

export function resolvePostHogApiTarget({
  apiKeyOverride,
  projectIdOverride,
  env,
}: {
  apiKeyOverride: string | undefined;
  projectIdOverride: string | undefined;
  env: Record<string, string | undefined>;
}): { apiKey: string; projectId: string; host: string } | undefined {
  const apiKey = apiKeyOverride ?? env.POSTHOG_CLI_API_KEY;
  const projectId = projectIdOverride ?? env.POSTHOG_CLI_PROJECT_ID;
  if (!apiKey || !projectId) {
    return undefined;
  }
  const host = normalizePostHogHost(env.POSTHOG_CLI_HOST ?? POSTHOG_DEFAULT_HOST);
  return { apiKey, projectId, host };
}
