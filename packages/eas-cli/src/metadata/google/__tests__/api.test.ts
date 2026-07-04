import crypto from 'node:crypto';

import fetch, { RequestError } from '../../../fetch';
import { GooglePlayApiClient, getAccessTokenAsync } from '../api';

jest.mock('../../../fetch', () => {
  const actual = jest.requireActual('../../../fetch');
  return { __esModule: true, ...actual, default: jest.fn() };
});

const fetchMock = jest.mocked(fetch);

// eslint-disable-next-line node/no-sync
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

describe(getAccessTokenAsync, () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({
      json: async () => ({ access_token: 'ya29.mock-token' }),
    } as any);
  });

  it('exchanges a signed RS256 JWT for an access token', async () => {
    const token = await getAccessTokenAsync({
      client_email: 'robot@project.iam.gserviceaccount.com',
      private_key: privateKey,
    });

    expect(token).toBe('ya29.mock-token');

    // The assertion is exchanged at Google's OAuth token endpoint with the JWT-bearer grant.
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://oauth2.googleapis.com/token');
    const body = new URLSearchParams(String(init?.body));
    expect(body.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');

    const assertion = body.get('assertion');
    expect(assertion).not.toBeNull();

    const segments = (assertion as string).split('.');
    expect(segments).toHaveLength(3);
    expect(segments.every(segment => /^[A-Za-z0-9_-]+$/.test(segment))).toBe(true);

    const [header, claims, signature] = segments;
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({
      alg: 'RS256',
      typ: 'JWT',
    });

    const payload = JSON.parse(Buffer.from(claims, 'base64url').toString());
    expect(payload.iss).toBe('robot@project.iam.gserviceaccount.com');
    expect(payload.scope).toBe('https://www.googleapis.com/auth/androidpublisher');
    expect(payload.aud).toBe('https://oauth2.googleapis.com/token');
    expect(payload.exp - payload.iat).toBe(3600);

    const verified = crypto
      .createVerify('RSA-SHA256')
      .update(`${header}.${claims}`)
      .verify(publicKey, Buffer.from(signature, 'base64url'));
    expect(verified).toBe(true);
  });

  it('throws when the token exchange returns no access token', async () => {
    fetchMock.mockResolvedValue({ json: async () => ({}) } as any);
    await expect(
      getAccessTokenAsync({ client_email: 'robot@project.iam', private_key: privateKey })
    ).rejects.toThrow(/did not return an access token/);
  });

  it('surfaces the HTTP status and response body when a request fails', async () => {
    fetchMock.mockRejectedValue(
      new RequestError('Request failed: 403 (Forbidden)', {
        status: 403,
        statusText: 'Forbidden',
        text: async () => 'The caller does not have permission',
      } as any)
    );

    await expect(
      getAccessTokenAsync({ client_email: 'robot@project.iam', private_key: privateKey })
    ).rejects.toThrow(/403 Forbidden — The caller does not have permission/);
  });
});

describe(GooglePlayApiClient, () => {
  const key = { client_email: 'robot@project.iam.gserviceaccount.com', private_key: privateKey };
  const packageName = 'com.example.app';
  const editsUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${packageName}/edits`;

  // Every request lazily exchanges the key for a token first; return a token for the OAuth
  // endpoint and the provided body for anything else.
  function mockResponses(body: unknown): void {
    fetchMock.mockReset();
    fetchMock.mockImplementation((async (url: string) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        return { json: async () => ({ access_token: 'ya29.mock-token' }) };
      }
      return { json: async () => body };
    }) as any);
  }

  /** Return the [url, init] of the first non-OAuth call (the actual API request). */
  function apiCall(): [string, any] {
    const call = fetchMock.mock.calls.find(
      ([url]) => url !== 'https://oauth2.googleapis.com/token'
    );
    return call as [string, any];
  }

  it('inserts an edit with a POST and returns the edit', async () => {
    mockResponses({ id: 'edit-1', expiryTimeSeconds: '123' });
    const client = new GooglePlayApiClient(key);

    const edit = await client.insertEditAsync(packageName);

    expect(edit).toEqual({ id: 'edit-1', expiryTimeSeconds: '123' });
    const [url, init] = apiCall();
    expect(url).toBe(editsUrl);
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer ya29.mock-token');
  });

  it('throws when the insert response has no edit id', async () => {
    mockResponses({});
    await expect(new GooglePlayApiClient(key).insertEditAsync(packageName)).rejects.toThrow(
      /did not return an edit id/
    );
  });

  it('commits an edit defaulting changesInReviewBehavior to ERROR_IF_IN_REVIEW', async () => {
    mockResponses({});
    await new GooglePlayApiClient(key).commitEditAsync(packageName, 'edit-1');

    const [url, init] = apiCall();
    expect(init.method).toBe('POST');
    const { pathname, searchParams } = new URL(url);
    expect(pathname).toBe(`/androidpublisher/v3/applications/${packageName}/edits/edit-1:commit`);
    expect(searchParams.get('changesInReviewBehavior')).toBe('ERROR_IF_IN_REVIEW');
    expect(searchParams.has('changesNotSentForReview')).toBe(false);
  });

  it('threads changesNotSentForReview and an explicit review behavior into the commit query', async () => {
    mockResponses({});
    await new GooglePlayApiClient(key).commitEditAsync(packageName, 'edit-1', {
      changesNotSentForReview: true,
      changesInReviewBehavior: 'CANCEL_IN_REVIEW_AND_SUBMIT',
    });

    const { searchParams } = new URL(apiCall()[0]);
    expect(searchParams.get('changesNotSentForReview')).toBe('true');
    expect(searchParams.get('changesInReviewBehavior')).toBe('CANCEL_IN_REVIEW_AND_SUBMIT');
  });

  it('deletes an edit with a DELETE', async () => {
    mockResponses({});
    await new GooglePlayApiClient(key).deleteEditAsync(packageName, 'edit-1');

    const [url, init] = apiCall();
    expect(url).toBe(`${editsUrl}/edit-1`);
    expect(init.method).toBe('DELETE');
  });

  it('lists listings with a GET and unwraps the listings array', async () => {
    mockResponses({ listings: [{ language: 'en-US', title: 'Hello' }] });
    const listings = await new GooglePlayApiClient(key).listListingsAsync(packageName, 'edit-1');

    expect(listings).toEqual([{ language: 'en-US', title: 'Hello' }]);
    const [url, init] = apiCall();
    expect(url).toBe(`${editsUrl}/edit-1/listings`);
    expect(init.method ?? 'GET').toBe('GET');
  });

  it('updates a listing with a PUT of the full listing body', async () => {
    mockResponses({ language: 'es-419', title: 'Hola' });
    const listing = { language: 'es-419', title: 'Hola', shortDescription: 'Corto' };
    await new GooglePlayApiClient(key).updateListingAsync(packageName, 'edit-1', listing);

    const [url, init] = apiCall();
    expect(url).toBe(`${editsUrl}/edit-1/listings/es-419`);
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body)).toEqual(listing);
  });

  it('patches the details with a PATCH', async () => {
    mockResponses({ contactEmail: 'dev@example.com' });
    await new GooglePlayApiClient(key).patchDetailsAsync(packageName, 'edit-1', {
      contactEmail: 'dev@example.com',
    });

    const [url, init] = apiCall();
    expect(url).toBe(`${editsUrl}/edit-1/details`);
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body)).toEqual({ contactEmail: 'dev@example.com' });
  });

  it('reuses a single access token across multiple requests', async () => {
    mockResponses({ id: 'edit-1' });
    const client = new GooglePlayApiClient(key);
    await client.insertEditAsync(packageName);
    await client.listListingsAsync(packageName, 'edit-1');

    const tokenCalls = fetchMock.mock.calls.filter(
      ([url]) => url === 'https://oauth2.googleapis.com/token'
    );
    expect(tokenCalls).toHaveLength(1);
  });
});
