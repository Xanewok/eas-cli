import fs from 'fs-extra';
import os from 'os';
import path from 'path';

import { downloadMetadataAsync } from '../download';
import { MetadataDownloadError } from '../errors';
import { getGooglePlayAuthAsync, isGooglePlayConfigured } from '../google/auth';
import { createEditAsync } from '../google/edit';

jest.mock('../../prompts');
jest.mock('../google/auth');
jest.mock('../google/edit');

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { confirmAsync } = require('../../prompts');

describe(downloadMetadataAsync, () => {
  let projectDir: string;

  beforeEach(async () => {
    projectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eas-metadata-download-'));

    jest.mocked(confirmAsync).mockResolvedValue(true);
    jest.mocked(isGooglePlayConfigured).mockReturnValue(true);
    jest
      .mocked(getGooglePlayAuthAsync)
      .mockResolvedValue({ client: {} as any, packageName: 'com.example.app' });
  });

  afterEach(async () => {
    await fs.remove(projectDir);
    jest.resetAllMocks();
  });

  it('keeps the existing googlePlay section on disk when the Google pull fails', async () => {
    const existing = {
      configVersion: 0,
      apple: { info: {} },
      googlePlay: { info: { 'en-US': { title: 'Existing' } } },
    };
    const configPath = path.join(projectDir, 'store.config.json');
    await fs.writeJSON(configPath, existing);

    jest.mocked(createEditAsync).mockRejectedValue(new Error('could not open edit'));

    await expect(
      downloadMetadataAsync({
        projectDir,
        profile: {} as any,
        androidProfile: {} as any,
        exp: {} as any,
        analytics: { logEvent: jest.fn() } as any,
        credentialsCtx: {} as any,
        vcsClient: {} as any,
        platforms: ['android'],
      })
    ).rejects.toBeInstanceOf(MetadataDownloadError);

    const after = await fs.readJSON(configPath);
    expect(after.googlePlay).toEqual({ info: { 'en-US': { title: 'Existing' } } });
  });

  it('does not write an invalid empty config stub when a Google-only pull fails with no existing config', async () => {
    jest.mocked(createEditAsync).mockRejectedValue(new Error('could not open edit'));
    const configPath = path.join(projectDir, 'store.config.json');

    await expect(
      downloadMetadataAsync({
        projectDir,
        profile: {} as any,
        androidProfile: {} as any,
        exp: {} as any,
        analytics: { logEvent: jest.fn() } as any,
        credentialsCtx: {} as any,
        vcsClient: {} as any,
        platforms: ['android'],
      })
    ).rejects.toBeInstanceOf(MetadataDownloadError);

    expect(await fs.pathExists(configPath)).toBe(false);
  });
});
