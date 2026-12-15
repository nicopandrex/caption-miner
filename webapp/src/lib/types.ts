// Shapes shared with the server (server/transcript.ts, server/youtube.ts).

export interface Token {
  w: string; // text as it appears in the line
  p: string; // contextual pinyin, "" for punctuation / non-Chinese
}

export interface DictEntry {
  p: string; // dictionary pinyin (tone marks)
  d: string[]; // definitions
}

export interface Line {
  start: number;
  end: number;
  text: string;
  tokens: Token[];
  en: string;
}

export interface TrackInfo {
  code: string;
  name: string;
  auto: boolean;
}

export interface Transcript {
  videoId: string;
  title: string;
  channel: string;
  tracks: TrackInfo[];
  track: TrackInfo;
  lines: Line[];
  dict: Record<string, DictEntry>;
  source: string;
}

export interface VideoSummary {
  id: string;
  title: string;
  channel: string;
  duration: string;
  views: string;
  published: string;
  thumbnail: string;
}

// ---- app-side ----

export type ClozeNumbering = 'separate' | 'together';
export type ClozeHint = 'none' | 'pinyin' | 'meaning';
export type EnglishMode = 'show' | 'blur' | 'hide';

export interface Settings {
  // AnkiMobile
  ankiProfile: string;
  ankiDeck: string;
  ankiNoteType: string;
  ankiTextField: string;
  ankiExtraField: string;
  ankiTags: string;
  // cards
  numbering: ClozeNumbering;
  hint: ClozeHint;
  // player
  showPinyin: boolean;
  english: EnglishMode;
  autoPause: boolean;
  pauseOnLookup: boolean;
  captionsOnlySearch: boolean;
}

export interface CardWord {
  w: string;
  p: string;
  d: string[];
}

export interface Card {
  id: string;
  createdAt: number;
  videoId: string;
  videoTitle: string;
  channel: string;
  start: number;
  end: number;
  sentence: string;
  /** Sentence pinyin, word by word. */
  pinyin: string;
  /** Anki "Text" field: the sentence with {{cN::...}} deletions. */
  cloze: string;
  /** The hidden words with their readings and meanings. */
  words: CardWord[];
  en: string;
  notes: string;
  sentAt: number | null;
}

export interface HistoryItem {
  id: string;
  title: string;
  channel: string;
  thumbnail: string;
  position: number;
  updatedAt: number;
}
