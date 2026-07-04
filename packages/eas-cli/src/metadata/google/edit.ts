import { GooglePlayApiClient } from './api';
import { logAsync } from '../utils/log';

/** The pre-resolved edit session an orchestrator threads through the Google tasks. */
export type EditContext = {
  client: GooglePlayApiClient;
  packageName: string;
  editId: string;
};

/** Open a new Play edit session; every task then mutates this single edit. */
export async function createEditAsync(
  client: GooglePlayApiClient,
  packageName: string
): Promise<string> {
  const edit = await logAsync(() => client.insertEditAsync(packageName), {
    pending: 'Opening a Google Play edit...',
    success: 'Opened a Google Play edit',
    failure: 'Failed opening a Google Play edit',
  });
  return edit.id;
}

/**
 * Close a Play edit session as a transaction. On success it commits (submitting the staged
 * changes for review); on any task failure it deletes the edit so nothing partial lands. When
 * the commit itself throws, it still best-effort deletes the edit before rethrowing so a broken
 * edit does not linger server-side. Pull calls this with `success: false` to always discard.
 */
export async function finalizeEditAsync(
  { client, packageName, editId }: EditContext,
  success: boolean,
  options: { changesNotSentForReview?: boolean } = {}
): Promise<void> {
  if (!success) {
    await logAsync(() => client.deleteEditAsync(packageName, editId), {
      pending: 'Discarding the Google Play edit...',
      success: 'Discarded the Google Play edit',
      failure: 'Failed discarding the Google Play edit',
    });
    return;
  }

  try {
    await logAsync(
      () =>
        client.commitEditAsync(packageName, editId, {
          changesNotSentForReview: options.changesNotSentForReview,
          changesInReviewBehavior: 'ERROR_IF_IN_REVIEW',
        }),
      {
        pending: 'Committing the Google Play edit...',
        success: 'Committed the Google Play edit',
        failure: 'Failed committing the Google Play edit',
      }
    );
  } catch (error: any) {
    await client.deleteEditAsync(packageName, editId).catch(() => {});
    // The common failure right after an `eas submit` is a release already in review, which the
    // `ERROR_IF_IN_REVIEW` default refuses to cancel. Point the user at both ways forward while
    // keeping the original API error for context.
    throw new Error(
      `Failed committing the Google Play edit. If a release is currently in review, retry once it ` +
        `completes, or set "changesNotSentForReview" in the Android submit profile to stage the ` +
        `changes without submitting them for review.\n\n${error.message ?? error}`,
      { cause: error }
    );
  }
}
