import type { GooglePlayApiClient, Listing } from './api';

/**
 * The fully prepared Google Play data, used within the `downloadAsync` or `uploadAsync` tasks.
 * The edit session (`client`, `packageName`, `editId`) is pre-resolved by the orchestrator, not
 * per-task, so every task mutates the same edit.
 */
export type GoogleData = {
  client: GooglePlayApiClient;
  packageName: string;
  editId: string;
  /** The listings currently staged in the edit, keyed by Play locale, populated by `prepareAsync` */
  listings: Record<string, Listing>;
};

/**
 * The unprepared partial Google Play data, used within the `prepareAsync` tasks.
 * The edit session is always present; each task populates the data it needs to sync.
 */
export type PartialGoogleData = Pick<GoogleData, 'client' | 'packageName' | 'editId'> &
  Partial<Omit<GoogleData, 'client' | 'packageName' | 'editId'>>;
