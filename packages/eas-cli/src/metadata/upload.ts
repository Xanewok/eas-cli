import { ExpoConfig } from '@expo/config';
import { Platform } from '@expo/eas-build-job';
import { SubmitProfile } from '@expo/eas-json';
import { v4 as uuidv4 } from 'uuid';

import { AppleData } from './apple/data';
import { createAppleTasks } from './apple/tasks';
import { getAppStoreAuthAsync } from './auth';
import { createAppleReader, createGoogleReader, loadConfigAsync } from './config/resolve';
import { MetadataConfig } from './config/schema';
import { MetadataPlatform } from './download';
import { MetadataUploadError, MetadataValidationError, logMetadataValidationError } from './errors';
import { getGooglePlayAuthAsync, isGooglePlayConfigured } from './google/auth';
import { GoogleData } from './google/data';
import { createEditAsync, finalizeEditAsync } from './google/edit';
import { createGoogleTasks } from './google/tasks';
import { subscribeTelemetryAsync } from './utils/telemetry';
import { Analytics, MetadataEvent } from '../analytics/AnalyticsManager';
import { CredentialsContext } from '../credentials/context';
import Log from '../log';
import { confirmAsync } from '../prompts';
import { Client } from '../vcs/vcs';

/**
 * Sync a local store configuration with the stores.
 * Both the App Store and Google Play listings are supported.
 */
export async function uploadMetadataAsync({
  projectDir,
  profile,
  androidProfile,
  exp,
  analytics,
  credentialsCtx,
  vcsClient,
  platforms,
}: {
  projectDir: string;
  profile: SubmitProfile;
  androidProfile?: SubmitProfile<Platform.ANDROID>;
  exp: ExpoConfig;
  analytics: Analytics;
  credentialsCtx: CredentialsContext;
  vcsClient: Client;
  platforms: MetadataPlatform[];
}): Promise<{ appleLink?: string; googlePlayLink?: string }> {
  const storeConfig = await loadConfigWithValidationPromptAsync(projectDir, profile);

  let appleLink: string | undefined;
  let googlePlayLink: string | undefined;

  // One store failing must not block the other; collect errors and surface them together so
  // handleMetadataError can print a friendly summary (see metadata/errors.ts).
  const errors: Error[] = [];
  let executionId: string | undefined;

  if (platforms.includes('ios') && storeConfig.apple) {
    const { app, auth } = await getAppStoreAuthAsync({
      exp,
      credentialsCtx,
      projectDir,
      profile,
    });

    const { unsubscribeTelemetry, executionId: appleExecutionId } = await subscribeTelemetryAsync(
      analytics,
      MetadataEvent.APPLE_METADATA_UPLOAD,
      { app, auth }
    );
    executionId = appleExecutionId;

    Log.addNewLineIfNone();
    Log.log('Uploading App Store configuration...');

    const appleErrors: Error[] = [];
    const config = createAppleReader(storeConfig);
    const tasks = createAppleTasks({
      // We need to resolve a different version as soon as possible.
      // This version is the parent model of all changes we are going to push.
      version: config.getVersion()?.versionString,
    });

    const taskCtx = { app };

    for (const task of tasks) {
      try {
        await task.prepareAsync({ context: taskCtx });
      } catch (error: any) {
        appleErrors.push(error);
      }
    }

    for (const task of tasks) {
      try {
        await task.uploadAsync({ config, context: taskCtx as AppleData });
      } catch (error: any) {
        appleErrors.push(error);
      }
    }

    unsubscribeTelemetry();

    if (appleErrors.length > 0) {
      errors.push(...appleErrors);
    } else {
      appleLink = `https://appstoreconnect.apple.com/apps/${app.id}/appstore`;
    }
  }

  if (platforms.includes('android') && storeConfig.googlePlay) {
    // On `--platform all`, skip Google Play when its credentials are not configured (warn, don't
    // fail) so a teammate without the gitignored service account key can still push Apple metadata;
    // an explicit `--platform android` fails loudly because the user asked only for it.
    if (!isGooglePlayConfigured(androidProfile)) {
      if (platforms.includes('ios')) {
        Log.warn(
          'Skipping Google Play: no "serviceAccountKeyPath" is configured in the Android submit profile of eas.json.'
        );
      } else {
        errors.push(
          new Error(
            'Syncing Google Play metadata requires a "serviceAccountKeyPath" in the Android submit profile of eas.json.'
          )
        );
      }
    } else {
      const googleExecutionId = uuidv4();
      executionId = executionId ?? googleExecutionId;

      const googleLink = await uploadGooglePlayConfigAsync({
        projectDir,
        exp,
        vcsClient,
        analytics,
        executionId: googleExecutionId,
        profile: androidProfile,
        config: storeConfig,
        errors,
      });
      if (googleLink) {
        googlePlayLink = googleLink;
      }
    }
  }

  if (errors.length > 0) {
    throw new MetadataUploadError(errors, executionId ?? '');
  }

  return { appleLink, googlePlayLink };
}

/**
 * Sync the Google Play listing config within a single edit session (a transaction): every task
 * mutates the same edit, which is committed on success and deleted on any error so nothing
 * partial lands. Errors are collected into the shared list rather than thrown, so a Google Play
 * failure is isolated and never blocks the App Store sync.
 */
async function uploadGooglePlayConfigAsync({
  projectDir,
  exp,
  vcsClient,
  analytics,
  executionId,
  profile,
  config,
  errors,
}: {
  projectDir: string;
  exp: ExpoConfig;
  vcsClient: Client;
  analytics: Analytics;
  executionId: string;
  profile?: SubmitProfile<Platform.ANDROID>;
  config: MetadataConfig;
  errors: Error[];
}): Promise<string | undefined> {
  const googleErrors: Error[] = [];
  let packageName: string | undefined;

  try {
    const auth = await getGooglePlayAuthAsync({ projectDir, exp, vcsClient, profile });
    const { client, changesNotSentForReview } = auth;
    packageName = auth.packageName;

    analytics.logEvent(MetadataEvent.GOOGLE_METADATA_UPLOAD, { executionId });

    Log.addNewLineIfNone();
    Log.log('Uploading Google Play configuration...');
    Log.warn(
      changesNotSentForReview
        ? 'The Google Play listing changes will be staged without submitting them for review.'
        : 'Committing a Google Play edit submits the listing changes for review.'
    );

    // Build the reader and tasks before opening the edit: a reader that throws (reachable via the
    // skip-validation "push anyway" path) then leaves no edit dangling server-side.
    const reader = createGoogleReader(config);
    const tasks = createGoogleTasks();
    const editId = await createEditAsync(client, packageName);
    const context: GoogleData = { client, packageName, editId, listings: {} };

    for (const task of tasks) {
      try {
        await task.prepareAsync({ context });
      } catch (error: any) {
        googleErrors.push(error);
      }
    }

    for (const task of tasks) {
      try {
        await task.uploadAsync({ config: reader, context });
      } catch (error: any) {
        googleErrors.push(error);
      }
    }

    try {
      await finalizeEditAsync(context, googleErrors.length === 0, { changesNotSentForReview });
    } catch (error: any) {
      googleErrors.push(error);
    }
  } catch (error: any) {
    googleErrors.push(error);
  }

  errors.push(...googleErrors);
  if (googleErrors.length > 0 || !packageName) {
    return undefined;
  }

  return `https://play.google.com/store/apps/details?id=${packageName}`;
}

async function loadConfigWithValidationPromptAsync(
  projectDir: string,
  profile: SubmitProfile
): Promise<MetadataConfig> {
  try {
    return await loadConfigAsync({ projectDir, profile });
  } catch (error) {
    if (error instanceof MetadataValidationError) {
      logMetadataValidationError(error);
      Log.newLine();
      Log.warn(
        'Without further updates, the current store configuration can fail to be synchronized with the App Store or pass App Store review.'
      );

      if (await confirmAsync({ message: 'Do you still want to push the store configuration?' })) {
        return await loadConfigAsync({ projectDir, profile, skipValidation: true });
      }
    }

    throw error;
  }
}
