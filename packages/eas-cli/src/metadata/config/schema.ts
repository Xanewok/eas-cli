import { AppleMetadata } from '../apple/types';
import { GooglePlayMetadata } from '../google/types';

export interface MetadataConfig {
  /** The store configuration version */
  configVersion: number;
  /** All App Store related configuration */
  apple?: AppleMetadata;
  /** All Google Play related configuration */
  googlePlay?: GooglePlayMetadata;
}
