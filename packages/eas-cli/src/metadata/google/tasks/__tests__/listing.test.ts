import { GooglePlayApiClient, Listing } from '../../api';
import { GoogleConfigReader } from '../../config/reader';
import { GoogleConfigWriter } from '../../config/writer';
import { GoogleData } from '../../data';
import { ListingTask } from '../listing';

jest.mock('../../../../ora');

function createContext(listings: Listing[] = []): GoogleData {
  const client = {
    listListingsAsync: jest.fn().mockResolvedValue(listings),
    updateListingAsync: jest.fn().mockImplementation(async (_pkg, _edit, listing) => listing),
  } as unknown as GooglePlayApiClient;

  return {
    client,
    packageName: 'com.example.app',
    editId: 'edit-1',
    listings: {},
  };
}

describe(ListingTask, () => {
  describe('prepareAsync', () => {
    it('keys the staged listings by language', async () => {
      const context = createContext([
        { language: 'en-US', title: 'Hello' },
        { language: 'pl-PL', title: 'Cześć' },
      ]);

      await new ListingTask().prepareAsync({ context });

      expect(context.listings).toEqual({
        'en-US': { language: 'en-US', title: 'Hello' },
        'pl-PL': { language: 'pl-PL', title: 'Cześć' },
      });
    });
  });

  describe('downloadAsync', () => {
    it('writes every staged listing into the config writer', async () => {
      const context = createContext();
      context.listings = { 'en-US': { language: 'en-US', title: 'Hello' } };
      const writer = new GoogleConfigWriter();

      await new ListingTask().downloadAsync({ config: writer, context });

      expect(writer.schema.info?.['en-US']).toMatchObject({ title: 'Hello' });
    });
  });

  describe('uploadAsync', () => {
    it('skips when no locales are configured', async () => {
      const context = createContext();
      await new ListingTask().uploadAsync({ config: new GoogleConfigReader({}), context });

      expect(context.client.updateListingAsync).not.toHaveBeenCalled();
    });

    it('PUTs the full listing body once per configured locale', async () => {
      const context = createContext();
      const config = new GoogleConfigReader({
        info: {
          'en-US': { title: 'Hello', shortDescription: 'Short' },
          'pl-PL': { title: 'Cześć' },
        },
      });

      await new ListingTask().uploadAsync({ config, context });

      expect(context.client.updateListingAsync).toHaveBeenCalledTimes(2);
      expect(context.client.updateListingAsync).toHaveBeenCalledWith('com.example.app', 'edit-1', {
        language: 'en-US',
        title: 'Hello',
        shortDescription: 'Short',
        fullDescription: undefined,
        video: undefined,
      });
      expect(context.client.updateListingAsync).toHaveBeenCalledWith('com.example.app', 'edit-1', {
        language: 'pl-PL',
        title: 'Cześć',
        shortDescription: undefined,
        fullDescription: undefined,
        video: undefined,
      });
    });

    it('never touches locales that are staged on Google Play but absent from the config', async () => {
      // "de-DE" exists on the store but is not in the config: it must be left untouched (upsert).
      const context = createContext([{ language: 'de-DE', title: 'Hallo' }]);
      await new ListingTask().prepareAsync({ context });

      const config = new GoogleConfigReader({ info: { 'en-US': { title: 'Hello' } } });
      await new ListingTask().uploadAsync({ config, context });

      expect(context.client.updateListingAsync).toHaveBeenCalledTimes(1);
      expect(context.client.updateListingAsync).toHaveBeenCalledWith(
        'com.example.app',
        'edit-1',
        expect.objectContaining({ language: 'en-US' })
      );
    });
  });
});
