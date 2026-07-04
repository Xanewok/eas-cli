import { GoogleConfigReader } from '../reader';
import { GoogleConfigWriter } from '../writer';

describe('setListing', () => {
  it('creates a listing, converting absent optional fields to undefined', () => {
    const writer = new GoogleConfigWriter();
    writer.setListing({ language: 'en-US', title: 'Hello' });

    expect(writer.schema.info?.['en-US']).toEqual({
      title: 'Hello',
      shortDescription: undefined,
      fullDescription: undefined,
      video: undefined,
    });
  });

  it('clears known fields left out of the listing but preserves unknown (future) keys', () => {
    const writer = new GoogleConfigWriter({
      info: { 'en-US': { title: 'Old', shortDescription: 'gone', futureField: 'keep' } as any },
    });
    writer.setListing({ language: 'en-US', title: 'New', fullDescription: 'Full' });

    expect(writer.schema.info?.['en-US']).toMatchObject({
      title: 'New',
      shortDescription: undefined,
      fullDescription: 'Full',
      futureField: 'keep',
    });
  });

  it('round-trips a reader listing back to the same body', () => {
    const listing = {
      language: 'es-419',
      title: 'Hola',
      shortDescription: 'Corto',
      fullDescription: 'Completo',
      video: 'https://youtu.be/abc',
    };

    const writer = new GoogleConfigWriter();
    writer.setListing(listing);

    const reader = new GoogleConfigReader(writer.schema);
    expect(reader.getListing('es-419')).toEqual(listing);
  });
});

describe('setDetails', () => {
  it('maps details attributes to contact fields', () => {
    const writer = new GoogleConfigWriter();
    writer.setDetails({
      defaultLanguage: 'en-US',
      contactEmail: 'dev@example.com',
      contactPhone: '+1',
      contactWebsite: 'https://example.com',
    });

    expect(writer.schema.contact).toEqual({
      email: 'dev@example.com',
      phone: '+1',
      website: 'https://example.com',
    });
  });
});
