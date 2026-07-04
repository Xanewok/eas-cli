import chalk from 'chalk';

import Log from '../../../log';
import { logAsync } from '../../utils/log';
import { GoogleTask, TaskDownloadOptions, TaskPrepareOptions, TaskUploadOptions } from '../task';

export class DetailsTask extends GoogleTask {
  public name = (): string => 'app details';

  public async prepareAsync(_options: TaskPrepareOptions): Promise<void> {
    // The app-wide details are a single resource fetched directly during download/upload;
    // there is nothing to prepare ahead of time.
  }

  public async downloadAsync({ config, context }: TaskDownloadOptions): Promise<void> {
    const details = await context.client.getDetailsAsync(context.packageName, context.editId);
    config.setDetails(details);
  }

  public async uploadAsync({ config, context }: TaskUploadOptions): Promise<void> {
    const details = config.getDetails();
    if (!details) {
      Log.log(chalk`{dim - Skipped app details update, not configured}`);
      return;
    }

    await logAsync(
      () => context.client.patchDetailsAsync(context.packageName, context.editId, details),
      {
        pending: 'Updating app details...',
        success: 'Updated app details',
        failure: 'Failed updating app details',
      }
    );
  }
}
