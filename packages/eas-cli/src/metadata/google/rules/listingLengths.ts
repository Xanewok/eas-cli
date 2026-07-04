import { truthy } from '../../../utils/expodash/filter';
import { IssueRule, IssueSeverity } from '../../config/issue';
import { GooglePlayInfo } from '../types';

/**
 * Google Play character limits for listing text. These are documented in the Play Console but
 * not enforced by the API, so they are warnings (not schema `maxLength`): a push still surfaces
 * the server's own 400 verbatim if Google tightens or changes them.
 * @see https://support.google.com/googleplay/android-developer/answer/9859152
 */
const LISTING_CHARACTER_LIMITS: Partial<Record<keyof GooglePlayInfo, number>> = {
  title: 30,
  shortDescription: 80,
  fullDescription: 4000,
};

export const listingLengths: IssueRule = {
  id: 'googlePlay.listing.length',
  severity: IssueSeverity.warn,
  validate(config) {
    const info = config.googlePlay?.info;
    if (!info || Object.keys(info).length === 0) {
      return null;
    }

    return Object.keys(info)
      .flatMap(locale =>
        Object.entries(LISTING_CHARACTER_LIMITS).map(([property, limit]) => {
          const value = info[locale][property as keyof GooglePlayInfo];
          // Count code points, not UTF-16 units, so an emoji (a surrogate pair) counts as one.
          const length = typeof value === 'string' ? [...value].length : 0;

          if (limit !== undefined && length > limit) {
            return {
              id: this.id,
              severity: this.severity,
              path: ['googlePlay', 'info', locale, property],
              message: `Google Play limits ${property} to ${limit} characters, but found ${length}.`,
            };
          }

          return null;
        })
      )
      .filter(truthy);
  },
};
