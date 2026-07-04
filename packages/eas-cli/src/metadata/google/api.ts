import crypto from 'node:crypto';

import fetch, { RequestError, RequestInit, Response } from '../../fetch';

const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ANDROID_PUBLISHER_URL = 'https://androidpublisher.googleapis.com/androidpublisher/v3';
const ANDROID_PUBLISHER_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';

export interface GoogleServiceAccountKey {
  client_email: string;
  private_key: string;
}

/** A localized store listing (the `edits.listings` resource). */
export interface Listing {
  language: string;
  title?: string;
  shortDescription?: string;
  fullDescription?: string;
  video?: string;
}

/** The response of `edits.listings.list`. */
export interface ListingsListResponse {
  listings?: Listing[];
}

/** The app-wide details (the `edits.details` resource). */
export interface AppDetails {
  defaultLanguage?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactWebsite?: string;
}

/** An in-progress edit session (the `edits` resource). */
export interface AppEdit {
  id: string;
  expiryTimeSeconds?: string;
}

/**
 * How `edits.commit` should treat a release that is currently in review.
 * The Play API defaults to `CANCEL_IN_REVIEW_AND_SUBMIT`, which can silently cancel an
 * in-review release; we default to `ERROR_IF_IN_REVIEW` so a metadata push never does that.
 */
export type ChangesInReviewBehavior = 'CANCEL_IN_REVIEW_AND_SUBMIT' | 'ERROR_IF_IN_REVIEW';

function base64url(data: string | Buffer): string {
  return Buffer.from(data).toString('base64url');
}

/** Exchange a service-account key for a short-lived Google Play Developer API access token. */
export async function getAccessTokenAsync(key: GoogleServiceAccountKey): Promise<string> {
  // Backdate the issue time to tolerate a local clock running ahead of Google's; otherwise the
  // token exchange rejects the assertion with "invalid_grant". Keep the window at exactly 3600s,
  // Google's maximum allowed assertion lifetime.
  const issuedAt = Math.floor(Date.now() / 1000) - 30;
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({
      iss: key.client_email,
      scope: ANDROID_PUBLISHER_SCOPE,
      aud: OAUTH_TOKEN_URL,
      iat: issuedAt,
      exp: issuedAt + 3600,
    })
  );
  const signature = base64url(
    crypto.createSign('RSA-SHA256').update(`${header}.${claims}`).sign(key.private_key)
  );
  const assertion = `${header}.${claims}.${signature}`;

  const response = await requestAsync(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });

  const { access_token: accessToken } = (await response.json()) as { access_token?: string };
  if (!accessToken) {
    throw new Error('Google Play token exchange did not return an access token.');
  }
  return accessToken;
}

/**
 * A thin client around the Google Play Developer API v3 `edits` endpoints.
 * It lazily exchanges the service-account key for an access token and caches it for the lifetime
 * of the client — a single push or pull run stays well within the token's one-hour validity.
 */
export class GooglePlayApiClient {
  private accessToken: string | undefined;

  public constructor(private readonly key: GoogleServiceAccountKey) {}

  /** Start a new edit session (`edits.insert`). */
  public async insertEditAsync(packageName: string): Promise<AppEdit> {
    const response = await this.requestAsync(this.editsUrl(packageName), { method: 'POST' });
    const edit = (await response.json()) as AppEdit;
    if (!edit.id) {
      throw new Error('Google Play did not return an edit id.');
    }
    return edit;
  }

  /**
   * Commit an edit session (`edits.commit`), which submits the staged changes for review.
   * Defaults `changesInReviewBehavior` to `ERROR_IF_IN_REVIEW` unless overridden.
   */
  public async commitEditAsync(
    packageName: string,
    editId: string,
    options: {
      changesNotSentForReview?: boolean;
      changesInReviewBehavior?: ChangesInReviewBehavior;
    } = {}
  ): Promise<void> {
    const query = new URLSearchParams();
    if (options.changesNotSentForReview !== undefined) {
      query.set('changesNotSentForReview', String(options.changesNotSentForReview));
    }
    query.set('changesInReviewBehavior', options.changesInReviewBehavior ?? 'ERROR_IF_IN_REVIEW');

    await this.requestAsync(`${this.editsUrl(packageName)}/${editId}:commit?${query.toString()}`, {
      method: 'POST',
    });
  }

  /** Abort an edit session (`edits.delete`); nothing staged in it lands. */
  public async deleteEditAsync(packageName: string, editId: string): Promise<void> {
    await this.requestAsync(`${this.editsUrl(packageName)}/${editId}`, { method: 'DELETE' });
  }

  /** List all localized listings staged in the edit (`edits.listings.list`). */
  public async listListingsAsync(packageName: string, editId: string): Promise<Listing[]> {
    const response = await this.requestAsync(`${this.editsUrl(packageName)}/${editId}/listings`);
    const body = (await response.json()) as ListingsListResponse;
    return body.listings ?? [];
  }

  /**
   * Create or replace a localized listing (`edits.listings.update`).
   * This is a PUT full-state upsert: fields omitted from the body are cleared, so callers must
   * send the complete listing.
   */
  public async updateListingAsync(
    packageName: string,
    editId: string,
    listing: Listing
  ): Promise<Listing> {
    const response = await this.requestAsync(
      `${this.editsUrl(packageName)}/${editId}/listings/${encodeURIComponent(listing.language)}`,
      { method: 'PUT', body: JSON.stringify(listing) }
    );
    return (await response.json()) as Listing;
  }

  /** Get the app-wide details (`edits.details.get`). */
  public async getDetailsAsync(packageName: string, editId: string): Promise<AppDetails> {
    const response = await this.requestAsync(`${this.editsUrl(packageName)}/${editId}/details`);
    return (await response.json()) as AppDetails;
  }

  /** Patch the app-wide details (`edits.details.patch`), leaving omitted fields unchanged. */
  public async patchDetailsAsync(
    packageName: string,
    editId: string,
    details: Partial<AppDetails>
  ): Promise<AppDetails> {
    const response = await this.requestAsync(`${this.editsUrl(packageName)}/${editId}/details`, {
      method: 'PATCH',
      body: JSON.stringify(details),
    });
    return (await response.json()) as AppDetails;
  }

  private editsUrl(packageName: string): string {
    return `${ANDROID_PUBLISHER_URL}/applications/${encodeURIComponent(packageName)}/edits`;
  }

  private async requestAsync(url: string, init?: RequestInit): Promise<Response> {
    if (!this.accessToken) {
      this.accessToken = await getAccessTokenAsync(this.key);
    }
    return await requestAsync(url, {
      ...init,
      headers: { ...authHeaders(this.accessToken), ...init?.headers },
    });
  }
}

function authHeaders(accessToken: string): Record<string, string> {
  return { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
}

async function requestAsync(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (error instanceof RequestError) {
      const body = await error.response.text().catch(() => '');
      throw new Error(
        `Google Play API request failed: ${error.response.status} ${error.response.statusText}` +
          (body ? ` — ${body}` : '')
      );
    }
    throw error;
  }
}
