import { DetailsTask } from './details';
import { ListingTask } from './listing';
import { GoogleTask } from '../task';

/** List of all eligible tasks to sync a local store configuration to Google Play. */
export function createGoogleTasks(): GoogleTask[] {
  return [new DetailsTask(), new ListingTask()];
}
