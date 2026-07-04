import { ExpoConfig } from '@expo/config';
import { Platform } from '@expo/eas-build-job';
import { SubmitProfile } from '@expo/eas-json';
import fs from 'fs-extra';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';

import { AppleData } from './apple/data';
import { createAppleTasks } from './apple/tasks';
import { getAppStoreAuthAsync } from './auth';
import {
  createAppleWriter,
  createGoogleWriter,
  getStaticConfigFilePath,
  writeStaticConfigAsync,
} from './config/resolve';
import { MetadataConfig } from './config/schema';
import { MetadataDownloadError, MetadataValidationError } from './errors';
import { getGooglePlayAuthAsync, isGooglePlayConfigured } from './google/auth';
import { GoogleData } from './google/data';
import { createEditAsync, finalizeEditAsync } from './google/edit';
import { createGoogleTasks } from './google/tasks';
import { subscribeTelemetryAsync } from './utils/telemetry';
import { Analytics, MetadataEvent } from '../analytics/AnalyticsManager';
import { CredentialsContext } from '../credentials/context';
import Log from '../log';
import { confirmAsync } from '../prompts';
import { truthy } from '../utils/expodash/filter';
import { Client } from '../vcs/vcs';

/** The stores a metadata pull can target. */
export type MetadataPlatform = 'ios' | 'android';

/**
 * Generate a local store configuration from the stores.
 * Pulls the App Store and/or Google Play sections, depending on `platforms`.
 */
export async function downloadMetadataAsync({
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
}): Promise<string> {
  const filePath = getStaticConfigFilePath({ projectDir, profile });
  const pullApple = platforms.includes('ios');
  const pullGoogle = platforms.includes('android');

  const fileExists = await fs.pathExists(filePath);
  if (fileExists) {
    const filePathRelative = path.relative(projectDir, filePath);
    const sections = [pullApple && 'Apple', pullGoogle && 'Google Play']
      .filter(truthy)
      .join(' and ');
    const overwrite = await confirmAsync({
      message: `Do you want to update the ${sections} section of the existing "${filePathRelative}"?`,
    });
    if (!overwrite) {
      throw new MetadataValidationError(`Store config already exists at "${filePath}"`);
    }
  }

  const errors: Error[] = [];
  let executionId: string | undefined;
  let appleWriter: ReturnType<typeof createAppleWriter> | undefined;
  let googleWriter: ReturnType<typeof createGoogleWriter> | undefined;

  if (pullApple) {
    const { app, auth } = await getAppStoreAuthAsync({
      exp,
      credentialsCtx,
      projectDir,
      profile,
    });

    const { unsubscribeTelemetry, executionId: appleExecutionId } = await subscribeTelemetryAsync(
      analytics,
      MetadataEvent.APPLE_METADATA_DOWNLOAD,
      { app, auth }
    );
    executionId = appleExecutionId;

    Log.addNewLineIfNone();
    Log.log('Downloading App Store config...');

    appleWriter = createAppleWriter();
    const tasks = createAppleTasks();
    const taskCtx = { app };

    for (const task of tasks) {
      try {
        await task.prepareAsync({ context: taskCtx });
      } catch (error: any) {
        errors.push(error);
      }
    }

    for (const task of tasks) {
      try {
        await task.downloadAsync({ config: appleWriter, context: taskCtx as AppleData });
      } catch (error: any) {
        errors.push(error);
      }
    }

    unsubscribeTelemetry();
  }

  if (pullGoogle) {
    // On `--platform all`, skip Google Play when its credentials are not configured (warn, don't
    // fail); an explicit `--platform android` fails loudly because the user asked for it.
    if (!isGooglePlayConfigured(androidProfile)) {
      if (pullApple) {
        Log.warn(
          'Skipping Google Play: no "serviceAccountKeyPath" is configured in the Android submit profile of eas.json.'
        );
      } else {
        errors.push(
          new Error(
            'Pulling Google Play metadata requires a "serviceAccountKeyPath" in the Android submit profile of eas.json.'
          )
        );
      }
    } else {
      const googleExecutionId = uuidv4();
      executionId = executionId ?? googleExecutionId;
      googleWriter = await downloadGooglePlayConfigAsync({
        projectDir,
        exp,
        vcsClient,
        analytics,
        executionId: googleExecutionId,
        profile: androidProfile,
        errors,
      });
    }
  }

  // Skip the write when neither writer ran and there is no existing config to merge into: a bare
  // `{ "configVersion": 0 }` stub would fail the schema's anyOf (it requires apple or googlePlay).
  if (appleWriter !== undefined || googleWriter !== undefined || fileExists) {
    // Spread only the writers that ran: an omitted section is preserved on disk by
    // writeStaticConfigAsync, whereas an empty one would overwrite it.
    const config: MetadataConfig = {
      configVersion: 0,
      ...(appleWriter ? { apple: appleWriter.schema } : {}),
      ...(googleWriter ? { googlePlay: googleWriter.schema } : {}),
    };

    const preservedSections = await writeStaticConfigAsync({ projectDir, profile, config });
    if (preservedSections.length > 0) {
      Log.log(`The existing ${preservedSections.join(', ')} section was left unchanged.`);
    }
  }

  if (errors.length > 0) {
    throw new MetadataDownloadError(errors, executionId ?? '');
  }

  return filePath;
}

/**
 * Pull the Google Play listing config within a single edit session, which is always deleted
 * afterwards — a pull never commits. Errors are collected into the shared list so a Google Play
 * failure is isolated and never blocks the App Store pull. Returns `undefined` on any error so
 * the caller omits (rather than empties) the `googlePlay` section, preserving what is on disk.
 */
async function downloadGooglePlayConfigAsync({
  projectDir,
  exp,
  vcsClient,
  analytics,
  executionId,
  profile,
  errors,
}: {
  projectDir: string;
  exp: ExpoConfig;
  vcsClient: Client;
  analytics: Analytics;
  executionId: string;
  profile?: SubmitProfile<Platform.ANDROID>;
  errors: Error[];
}): Promise<ReturnType<typeof createGoogleWriter> | undefined> {
  let client;
  let packageName: string;
  try {
    const auth = await getGooglePlayAuthAsync({ projectDir, exp, vcsClient, profile });
    client = auth.client;
    packageName = auth.packageName;
  } catch (error: any) {
    errors.push(error);
    return undefined;
  }

  analytics.logEvent(MetadataEvent.GOOGLE_METADATA_DOWNLOAD, { executionId });

  Log.addNewLineIfNone();
  Log.log('Downloading Google Play config...');

  let editId: string;
  try {
    editId = await createEditAsync(client, packageName);
  } catch (error: any) {
    errors.push(error);
    return undefined;
  }

  const writer = createGoogleWriter();
  const context: GoogleData = { client, packageName, editId, listings: {} };
  const tasks = createGoogleTasks();

  // Collect failures locally so a partially-populated writer never overwrites an existing, intact
  // section: on any error we return `undefined` and let the caller keep what is already on disk.
  const googleErrors: Error[] = [];

  for (const task of tasks) {
    try {
      await task.prepareAsync({ context });
    } catch (error: any) {
      googleErrors.push(error);
    }
  }

  for (const task of tasks) {
    try {
      await task.downloadAsync({ config: writer, context });
    } catch (error: any) {
      googleErrors.push(error);
    }
  }

  try {
    await finalizeEditAsync(context, false);
  } catch (error: any) {
    googleErrors.push(error);
  }

  errors.push(...googleErrors);
  return googleErrors.length > 0 ? undefined : writer;
}
