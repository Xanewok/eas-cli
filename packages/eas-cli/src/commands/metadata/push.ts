import { Platform } from '@expo/eas-build-job';
import { EasJsonAccessor } from '@expo/eas-json';
import { Flags } from '@oclif/core';

import { ensureProjectConfiguredAsync } from '../../build/configure';
import EasCommand from '../../commandUtils/EasCommand';
import { CredentialsContext } from '../../credentials/context';
import Log, { learnMore } from '../../log';
import { MetadataPlatform } from '../../metadata/download';
import { handleMetadataError } from '../../metadata/errors';
import { uploadMetadataAsync } from '../../metadata/upload';
import { getAndroidSubmitProfileAsync, getProfilesAsync } from '../../utils/profiles';

export default class MetadataPush extends EasCommand {
  static override description = 'sync the local store configuration to the app stores';

  static override flags = {
    profile: Flags.string({
      char: 'e',
      description:
        'Name of the submit profile from eas.json. Defaults to "production" if defined in eas.json.',
    }),
    platform: Flags.enum<'ios' | 'android' | 'all'>({
      char: 'p',
      description: 'The store platforms to sync the store configuration to.',
      options: ['ios', 'android', 'all'],
      default: 'all',
    }),
  };

  static override contextDefinition = {
    ...this.ContextOptions.ProjectConfig,
    ...this.ContextOptions.LoggedIn,
    ...this.ContextOptions.Analytics,
    ...this.ContextOptions.Vcs,
  };

  async runAsync(): Promise<void> {
    Log.warn('EAS Metadata is in beta and subject to breaking changes.');

    const { flags } = await this.parse(MetadataPush);
    const {
      loggedIn: { actor, graphqlClient },
      privateProjectConfig: { exp, projectId, projectDir },
      analytics,
      vcsClient,
    } = await this.getContextAsync(MetadataPush, {
      nonInteractive: false,
      withServerSideEnvironment: null,
    });

    // this command is interactive (all nonInteractive flags passed to utility functions are false)
    await ensureProjectConfiguredAsync({ projectDir, nonInteractive: false, vcsClient });

    const platforms: MetadataPlatform[] =
      flags.platform === 'all' ? ['ios', 'android'] : [flags.platform];

    const easJsonAccessor = EasJsonAccessor.fromProjectPath(projectDir);
    const submitProfiles = await getProfilesAsync({
      type: 'submit',
      easJsonAccessor,
      platforms: [Platform.IOS],
      profileName: flags.profile,
      projectDir,
    });

    if (submitProfiles.length !== 1) {
      throw new Error('Metadata only supports a single submit profile.');
    }

    const submitProfile = submitProfiles[0].profile;
    const androidProfile = platforms.includes('android')
      ? await getAndroidSubmitProfileAsync(easJsonAccessor, flags.profile, projectDir)
      : undefined;

    const credentialsCtx = new CredentialsContext({
      projectInfo: { exp, projectId },
      projectDir,
      user: actor,
      graphqlClient,
      analytics,
      nonInteractive: false,
      vcsClient,
    });

    try {
      const { appleLink, googlePlayLink } = await uploadMetadataAsync({
        analytics,
        exp,
        credentialsCtx,
        projectDir,
        profile: submitProfile,
        androidProfile,
        vcsClient,
        platforms,
      });

      Log.addNewLineIfNone();
      Log.log('🎉 Store configuration is synced with the app stores.');
      if (appleLink) {
        Log.log(learnMore(appleLink, { learnMoreMessage: 'See the changes in App Store Connect' }));
      }
      if (googlePlayLink) {
        Log.log(learnMore(googlePlayLink, { learnMoreMessage: 'See the changes in Google Play' }));
      }
    } catch (error: any) {
      handleMetadataError(error);
    }
  }
}
