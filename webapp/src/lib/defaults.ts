import type { Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  defaultDeck: 'Chinese Mining',
  numbering: 'separate',
  // The blank's hint is the word's English meaning (editable per card).
  hint: 'meaning',
  showPinyin: true,
  english: 'blur',
  autoPause: false,
  pauseOnLookup: true,
  captionsOnlySearch: true,
  // Try YouTube's embed; switch to the downloaded copy if it refuses.
  playerMode: 'embed',
};
