import { ExpoConfig } from '@expo/config';
import { Platform } from '@expo/eas-build-job';
import { SubmitProfile } from '@expo/eas-json';
import path from 'path';

import { GooglePlayApiClient } from './api';
import { readAndValidateServiceAccountKey } from '../../credentials/android/utils/googleServiceAccountKey';
import { getApplicationIdAsync } from '../../project/android/applicationId';
import { Client } from '../../vcs/vcs';

export type MetadataGooglePlayAuthentication = {
  /** The client to sync Google Play data with */
  client: GooglePlayApiClient;
  /** The Android application id (package name) to target */
  packageName: string;
  /** Whether commits should stage changes without submitting them for review */
  changesNotSentForReview?: boolean;
};

/**
 * Whether a profile can resolve Google Play credentials, without actually resolving them.
 * Used so `metadata:pull --platform all` can skip Google Play with a warning instead of failing
 * when no service account key is configured.
 */
export function isGooglePlayConfigured(profile?: SubmitProfile<Platform.ANDROID>): boolean {
  return Boolean(profile?.serviceAccountKeyPath);
}

/**
 * To start syncing Google Play data, we need an authenticated API client and the package name.
 * The service account key comes from the Android submit profile's `serviceAccountKeyPath`, and
 * the package name from its `applicationId` (falling back to the resolved project application id).
 */
export async function getGooglePlayAuthAsync({
  projectDir,
  exp,
  vcsClient,
  profile,
}: {
  projectDir: string;
  exp: ExpoConfig;
  vcsClient: Client;
  profile?: SubmitProfile<Platform.ANDROID>;
}): Promise<MetadataGooglePlayAuthentication> {
  const serviceAccountKeyPath = profile?.serviceAccountKeyPath;
  if (!serviceAccountKeyPath) {
    throw new Error(
      'Syncing Google Play metadata requires a "serviceAccountKeyPath" in the Android submit profile of eas.json.'
    );
  }

  const key = readAndValidateServiceAccountKey(path.resolve(projectDir, serviceAccountKeyPath));
  const packageName =
    profile?.applicationId ?? (await getApplicationIdAsync(projectDir, exp, vcsClient));

  return {
    client: new GooglePlayApiClient(key),
    packageName,
    changesNotSentForReview: profile?.changesNotSentForReview,
  };
}
