import { AppDetails, Listing } from '../api';
import { GooglePlayInfo, GooglePlayMetadata } from '../types';

/**
 * Serializes Google Play API resources into the metadata configuration schema.
 * This uses version 0 of the config schema.
 */
export class GoogleConfigWriter {
  public constructor(public readonly schema: Partial<GooglePlayMetadata> = {}) {}

  public setListing(listing: Listing): void {
    this.schema.info = this.schema.info ?? {};
    const existing = this.schema.info[listing.language] ?? {};

    // Play returns a title for every real listing; preserve any existing value rather than
    // fabricating an empty string on the off chance it is missing.
    this.schema.info[listing.language] = {
      ...existing,
      ...(listing.title !== undefined ? { title: listing.title } : {}),
      shortDescription: optional(listing.shortDescription),
      fullDescription: optional(listing.fullDescription),
      video: optional(listing.video),
    } as GooglePlayInfo;
  }

  public setDetails(details: AppDetails): void {
    const contact = {
      email: optional(details.contactEmail),
      phone: optional(details.contactPhone),
      website: optional(details.contactWebsite),
    };

    // Skip an all-empty contact so a pull never writes `"contact": {}`.
    if (contact.email || contact.phone || contact.website) {
      this.schema.contact = contact;
    }
  }
}

/** Helper function to convert `T | null` to `T | undefined`, required for the entity properties */
function optional<T>(value: T | null | undefined): T | undefined {
  return value ?? undefined;
}
