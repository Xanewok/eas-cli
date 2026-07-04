import { Platform } from '@expo/eas-build-job';
import { EasJsonAccessor } from '@expo/eas-json';
import { Flags } from '@oclif/core';
import chalk from 'chalk';
import path from 'path';

import { ensureProjectConfiguredAsync } from '../../build/configure';
import EasCommand from '../../commandUtils/EasCommand';
import { CredentialsContext } from '../../credentials/context';
import Log, { learnMore } from '../../log';
import { MetadataPlatform, downloadMetadataAsync } from '../../metadata/download';
import { handleMetadataError } from '../../metadata/errors';
import { getAndroidSubmitProfileAsync, getProfilesAsync } from '../../utils/profiles';

export default class MetadataPull extends EasCommand {
  static override description = 'generate the local store configuration from the app stores';

  static override flags = {
    profile: Flags.string({
      char: 'e',
      description:
        'Name of the submit profile from eas.json. Defaults to "production" if defined in eas.json.',
    }),
    platform: Flags.enum<'ios' | 'android' | 'all'>({
      char: 'p',
      description: 'The store platforms to pull the store configuration from.',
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

    const { flags } = await this.parse(MetadataPull);
    const {
      loggedIn: { actor, graphqlClient },
      privateProjectConfig: { exp, projectId, projectDir },
      analytics,
      vcsClient,
    } = await this.getContextAsync(MetadataPull, {
      nonInteractive: false,
      withServerSideEnvironment: null,
    });

    // this command is interactive (all nonInteractive flags passed to utility functions are false)
    await ensureProjectConfiguredAsync({ projectDir, nonInteractive: false, vcsClient });

    const platforms: MetadataPlatform[] =
      flags.platform === 'all' ? ['ios', 'android'] : [flags.platform];

    const easJsonAccessor = EasJsonAccessor.fromProjectPath(projectDir);

    // The iOS submit profile is always resolved: it carries the metadataPath that determines the
    // store config file location (Android submit profiles have no metadataPath). It is only used
    // for the App Store pull itself when the ios platform is selected.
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
      const filePath = await downloadMetadataAsync({
        analytics,
        exp,
        credentialsCtx,
        projectDir,
        profile: submitProfile,
        androidProfile,
        vcsClient,
        platforms,
      });
      const relativePath = path.relative(process.cwd(), filePath);

      Log.addNewLineIfNone();
      Log.log(`🎉 Your store config is ready.

- Update the ${chalk.bold(relativePath)} file to prepare the app information.
- Run ${chalk.bold('eas submit')} or manually upload a new app version to the app stores.
- Once the app is uploaded, run ${chalk.bold('eas metadata:push')} to sync the store config.
- ${learnMore('https://docs.expo.dev/eas-metadata/introduction/')}`);
    } catch (error: any) {
      handleMetadataError(error);
    }
  }
}
