import uniq from '../../../utils/expodash/uniq';
import { AppDetails, Listing } from '../api';
import { GooglePlayMetadata } from '../types';

/**
 * Deserializes the metadata config schema into Google Play API request bodies.
 * This uses version 0 of the config schema.
 */
export class GoogleConfigReader {
  public constructor(public readonly schema: GooglePlayMetadata) {}

  public getLocales(): string[] {
    return uniq(Object.keys(this.schema.info ?? {}));
  }

  /** Get the full `Listing` body for a locale, ready for `edits.listings.update` (a PUT upsert). */
  public getListing(locale: string): Listing | null {
    const info = this.schema.info?.[locale];
    if (!info) {
      return null;
    }

    return {
      language: locale,
      title: info.title,
      shortDescription: info.shortDescription,
      fullDescription: info.fullDescription,
      video: info.video,
    };
  }

  public getDetails(): Partial<AppDetails> | null {
    const contact = this.schema.contact;
    if (!contact) {
      return null;
    }

    // Nothing to patch when every contact field is empty; avoid PATCHing an empty body.
    if (!contact.email && !contact.phone && !contact.website) {
      return null;
    }

    return {
      contactEmail: contact.email,
      contactPhone: contact.phone,
      contactWebsite: contact.website,
    };
  }
}
