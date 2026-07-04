import chalk from 'chalk';

import Log from '../../../log';
import { logAsync } from '../../utils/log';
import { isGooglePlayLocale } from '../config/locales';
import { GoogleTask, TaskDownloadOptions, TaskPrepareOptions, TaskUploadOptions } from '../task';

export class ListingTask extends GoogleTask {
  public name = (): string => 'app listing';

  public async prepareAsync({ context }: TaskPrepareOptions): Promise<void> {
    const listings = await context.client.listListingsAsync(context.packageName, context.editId);
    context.listings = Object.fromEntries(listings.map(listing => [listing.language, listing]));
  }

  public async downloadAsync({ config, context }: TaskDownloadOptions): Promise<void> {
    for (const listing of Object.values(context.listings)) {
      if (!isGooglePlayLocale(listing.language)) {
        Log.warn(
          `Google Play returned an unknown listing locale "${listing.language}"; it may not validate against the store config schema.`
        );
      }
      config.setListing(listing);
    }
  }

  public async uploadAsync({ config, context }: TaskUploadOptions): Promise<void> {
    const locales = config.getLocales();
    if (locales.length <= 0) {
      Log.log(chalk`{dim - Skipped listing update, no locales configured}`);
      return;
    }

    for (const locale of locales) {
      const listing = config.getListing(locale);
      if (!listing) {
        continue;
      }

      // `edits.listings.update` upserts per locale: locales absent from the config are never touched.
      const exists = Boolean(context.listings[locale]);
      await logAsync(
        () => context.client.updateListingAsync(context.packageName, context.editId, listing),
        {
          pending: `${exists ? 'Updating' : 'Creating'} listing for ${chalk.bold(locale)}...`,
          success: `${exists ? 'Updated' : 'Created'} listing for ${chalk.bold(locale)}`,
          failure: `Failed ${exists ? 'updating' : 'creating'} listing for ${chalk.bold(locale)}`,
        }
      );
    }
  }
}
