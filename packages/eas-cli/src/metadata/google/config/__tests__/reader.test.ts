import { GoogleConfigReader } from '../reader';

describe(GoogleConfigReader, () => {
  describe('getLocales', () => {
    it('returns the configured listing locales', () => {
      const reader = new GoogleConfigReader({
        info: { 'en-US': { title: 'Hello' }, 'pl-PL': { title: 'Cześć' } },
      });
      expect(reader.getLocales()).toEqual(['en-US', 'pl-PL']);
    });

    it('returns an empty list when no info is configured', () => {
      expect(new GoogleConfigReader({}).getLocales()).toEqual([]);
    });
  });

  describe('getListing', () => {
    it('returns the full listing body for a configured locale', () => {
      const reader = new GoogleConfigReader({
        info: {
          'en-US': {
            title: 'Hello',
            shortDescription: 'Short',
            fullDescription: 'Full',
            video: 'https://youtu.be/abc',
          },
        },
      });

      expect(reader.getListing('en-US')).toEqual({
        language: 'en-US',
        title: 'Hello',
        shortDescription: 'Short',
        fullDescription: 'Full',
        video: 'https://youtu.be/abc',
      });
    });

    it('returns null for an unconfigured locale', () => {
      expect(new GoogleConfigReader({ info: {} }).getListing('en-US')).toBeNull();
    });
  });

  describe('getDetails', () => {
    it('maps contact fields to the details attributes', () => {
      const reader = new GoogleConfigReader({
        contact: { email: 'dev@example.com', phone: '+1', website: 'https://example.com' },
      });
      expect(reader.getDetails()).toEqual({
        contactEmail: 'dev@example.com',
        contactPhone: '+1',
        contactWebsite: 'https://example.com',
      });
    });

    it('returns null when no contact is configured', () => {
      expect(new GoogleConfigReader({}).getDetails()).toBeNull();
    });
  });
});
