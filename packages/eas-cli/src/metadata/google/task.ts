import { GoogleConfigReader } from './config/reader';
import { GoogleConfigWriter } from './config/writer';
import { GoogleData, PartialGoogleData } from './data';

export abstract class GoogleTask {
  /** Get a description from the task to use as section headings in the log */
  public abstract name(): string;

  /** Prepare the data from Google Play to start syncing with the store configuration */
  public abstract prepareAsync(options: TaskPrepareOptions): Promise<void>;

  /** Download all information from Google Play to generate the store configuration */
  public abstract downloadAsync(options: TaskDownloadOptions): Promise<void>;

  /** Upload all information from the store configuration to Google Play */
  public abstract uploadAsync(options: TaskUploadOptions): Promise<void>;
}

export type TaskPrepareOptions = {
  context: PartialGoogleData;
};

export type TaskDownloadOptions = {
  config: GoogleConfigWriter;
  context: GoogleData;
};

export type TaskUploadOptions = {
  config: GoogleConfigReader;
  context: GoogleData;
};
