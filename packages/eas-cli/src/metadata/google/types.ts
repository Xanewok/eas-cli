/** A Google Play listing locale, keyed by Play's native code (e.g. `en-US`, `es-419`, `iw-IL`). */
export type GooglePlayLocale = string;

export interface GooglePlayMetadata {
  /** Localized store listing data, keyed by Google Play locale code */
  info?: Record<GooglePlayLocale, GooglePlayInfo>;
  /** App-wide contact details, shown on the store listing */
  contact?: GooglePlayContact;
}

export interface GooglePlayInfo {
  /** The listing title (Google Play limits this to 30 characters) */
  title: string;
  /** The short description (Google Play limits this to 80 characters) */
  shortDescription?: string;
  /** The full description (Google Play limits this to 4000 characters) */
  fullDescription?: string;
  /** A YouTube URL for the listing's promo video */
  video?: string;
}

export interface GooglePlayContact {
  email?: string;
  phone?: string;
  website?: string;
}
