import { bunyan } from '@expo/logger';
import fetch, { Response } from 'node-fetch';
import { z } from 'zod';

export const POSTHOG_DEFAULT_HOST = 'https://us.posthog.com';

const QueryResponseSchema = z.object({ results: z.array(z.array(z.unknown())) });

export async function runPostHogQueryAsync({
  logger,
  host,
  apiKey,
  projectId,
  query,
}: {
  logger: bunyan;
  host: string;
  apiKey: string;
  projectId: string;
  query: string;
}): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${host}/api/projects/${encodeURIComponent(projectId)}/query/`, {
      method: 'POST',
      headers: postHogAuthHeaders(apiKey),
      body: JSON.stringify({ query: { kind: 'HogQLQuery', query }, refresh: 'blocking' }),
    });
  } catch (error) {
    logger.debug(error);
    logger.warn('Running the PostHog query failed with a network error; retrying.');
    return undefined;
  }

  if (response.status === 403) {
    throw new Error(
      'Running the PostHog query was forbidden (403). The personal API key likely lacks the "query:read" scope.'
    );
  }
  if (response.status >= 500 || response.status === 429) {
    logger.warn(`Running the PostHog query failed with status ${response.status}; retrying.`);
    return undefined;
  }
  if (!response.ok) {
    throw new Error(
      `Running the PostHog query failed with ${await readPostHogErrorAsync(response)}.`
    );
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    logger.debug(error);
    logger.warn('The PostHog query response was not valid JSON; retrying.');
    return undefined;
  }

  const parsed = QueryResponseSchema.safeParse(body);
  return parsed.success ? parsed.data.results[0]?.[0] : undefined;
}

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
