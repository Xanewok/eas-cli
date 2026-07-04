import { googlePlayLocales } from '../locales';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const metadataSchema = require('../../../../../schema/metadata-0.json');

describe('googlePlayLocales', () => {
  it('matches the googlePlay.info locale keys in the JSON schema', () => {
    const schemaLocales = Object.keys(
      metadataSchema.definitions.GooglePlayConfig.properties.info.properties
    );

    expect(schemaLocales.slice().sort()).toEqual([...googlePlayLocales].sort());
  });
});
