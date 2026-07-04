import { SubmitProfile } from '@expo/eas-json';
import { vol } from 'memfs';

import { writeStaticConfigAsync } from '../resolve';
import { MetadataConfig } from '../schema';

jest.mock('fs');

const projectDir = '/app';
const configPath = '/app/store.config.json';
const profile = {} as SubmitProfile;

function readWrittenConfig(): MetadataConfig {
  return JSON.parse(vol.toJSON()[configPath] as string);
}

describe(writeStaticConfigAsync, () => {
  afterEach(() => {
    vol.reset();
  });

  it('replaces the Apple section but preserves Google Play on an iOS-only pull', async () => {
    vol.fromJSON({
      [configPath]: JSON.stringify({
        configVersion: 0,
        apple: { version: '1.0.0' },
        googlePlay: { info: { 'pl-PL': { title: 'Cześć' } } },
      }),
    });

    const preservedSections = await writeStaticConfigAsync({
      projectDir,
      profile,
      config: { configVersion: 0, apple: { version: '2.0.0' } },
    });

    expect(preservedSections).toEqual(['googlePlay']);
    const written = readWrittenConfig();
    expect(written.apple).toEqual({ version: '2.0.0' });
    expect(written.googlePlay).toEqual({ info: { 'pl-PL': { title: 'Cześć' } } });
  });

  it('replaces the Google Play section but preserves Apple on an Android-only pull', async () => {
    vol.fromJSON({
      [configPath]: JSON.stringify({
        configVersion: 0,
        apple: { version: '1.0.0' },
        googlePlay: { info: { 'en-US': { title: 'old' } } },
      }),
    });

    const preservedSections = await writeStaticConfigAsync({
      projectDir,
      profile,
      config: { configVersion: 0, googlePlay: { info: { 'en-US': { title: 'new' } } } },
    });

    expect(preservedSections).toEqual(['apple']);
    const written = readWrittenConfig();
    expect(written.apple).toEqual({ version: '1.0.0' });
    expect(written.googlePlay).toEqual({ info: { 'en-US': { title: 'new' } } });
  });

  it('writes a fresh config when none exists', async () => {
    vol.fromJSON({ '/app/.keep': '' });

    const preservedSections = await writeStaticConfigAsync({
      projectDir,
      profile,
      config: { configVersion: 0, apple: { version: '1.0.0' } },
    });

    expect(preservedSections).toEqual([]);
    expect(readWrittenConfig()).toEqual({ configVersion: 0, apple: { version: '1.0.0' } });
  });

  it('throws when the existing config is not a JSON object', async () => {
    vol.fromJSON({ [configPath]: 'not json' });

    await expect(
      writeStaticConfigAsync({ projectDir, profile, config: { configVersion: 0, apple: {} } })
    ).rejects.toThrow(/is not a JSON object/);
  });

  it('writes the static .json sibling for a dynamic .js config profile', async () => {
    vol.fromJSON({ '/app/.keep': '' });

    await writeStaticConfigAsync({
      projectDir,
      profile: { metadataPath: 'store.config.js' } as SubmitProfile,
      config: { configVersion: 0, apple: { version: '1.0.0' } },
    });

    expect(vol.toJSON()[configPath]).toBeDefined();
  });
});
