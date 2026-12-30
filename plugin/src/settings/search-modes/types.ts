import type { SearchSettings } from '../../../../core/src/contracts/search-settings.ts';
import type { PictureLimitSettings } from '../plugin-settings-schema/picture-limit-settings.ts';

/** Search settings with a name. The built-in ones can't be changed here. */
export type SearchMode = { id: string; name: string; settings: SearchSettings };

/** Every mode in the order of the list, and the one that new chats start with. */
export type SearchModes = { list: readonly SearchMode[]; defaultId: string };

/** The parts of Logseq's settings for this plugin that say how a chat searches. */
export type StoredSearchModes = PictureLimitSettings & {
  /** The user's own modes and the default one, as JSON. */
  prefSearchModes?: string;
  rrf?: unknown;
  chatAnswersPerSearch?: unknown;
  krakenLevelsUp?: unknown;
  krakenLevelsDown?: unknown;
  krakenReportTokens?: unknown;
  krakenWeb?: unknown;
};
