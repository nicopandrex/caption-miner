import type { Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  ankiProfile: '',
  ankiDeck: 'Chinese Mining',
  // AnkiMobile's built-in cloze note type and its two fields.
  ankiNoteType: 'Cloze',
  ankiTextField: 'Text',
  ankiExtraField: 'Back Extra',
  ankiTags: 'caption-miner',
  numbering: 'separate',
  hint: 'none',
  showPinyin: true,
  english: 'blur',
  autoPause: false,
  pauseOnLookup: true,
  captionsOnlySearch: true,
};
