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
  /** 'pinyin': the only Chinese captions are pinyin, so nothing can be looked up. */
  notice?: 'pinyin';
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
export type PlayerMode = 'embed' | 'local';

/** Per-device preferences (kept in this browser's localStorage). */
export interface Settings {
  defaultDeck: string;
  numbering: ClozeNumbering;
  hint: ClozeHint;
  showPinyin: boolean;
  english: EnglishMode;
  autoPause: boolean;
  pauseOnLookup: boolean;
  captionsOnlySearch: boolean;
  playerMode: PlayerMode;
}

/**
 * The note's fields, in Anki order. Every card has all of them (empty when
 * unused); the layout decides which ones show on the front and back.
 */
export const FIELD_NAMES = [
  'Text', // sentence with cloze deletions: 我最{{c1::喜欢::to like}}吃饺子。
  'Word', // the hidden word(s)
  'Pinyin', // their pinyin
  'Meaning', // their dictionary meanings
  'Sentence', // the plain sentence
  'SentencePinyin',
  'Translation', // English for the whole sentence
  'Audio', // [sound:cm-....mp3], filled in by the server
  'Source', // link back to the moment in the video
  'Notes',
  'Image', // <img src="cm-....jpg">, a frame from the video, filled in by the server
] as const;
export type FieldName = (typeof FIELD_NAMES)[number];
export type Fields = Record<FieldName, string>;

export type AudioState = 'none' | 'pending' | 'ready' | 'error';

/** A card as stored by the server (data/store.json). */
export interface Card {
  id: string;
  deck: string;
  createdAt: number;
  updatedAt: number;
  exportedAt: number | null;
  videoId: string;
  videoTitle: string;
  channel: string;
  /** The caption line(s) the card came from, in seconds. */
  start: number;
  end: number;
  /** The audio clip's range (line range plus padding, adjustable). */
  clipStart: number;
  clipEnd: number;
  fields: Fields;
  audio: { state: AudioState; file?: string; error?: string };
  /** The frame on the card (cards made before images have none). */
  image?: { state: AudioState; file?: string; error?: string };
  /** Where in the video the frame is taken, in seconds. */
  imageTime?: number;
}

/** What the client sends to create a card; the server fills in the rest. */
export type NewCard = Pick<Card, 'deck' | 'videoId' | 'videoTitle' | 'channel' | 'start' | 'end' | 'clipStart' | 'clipEnd' | 'fields'> & { imageTime?: number };

export type Block = FieldName | 'Divider';

/** Card layout: which fields show on each side, in order, plus styling. */
export interface Layout {
  front: Block[];
  back: Block[];
  css: string;
  /** Use frontHtml/backHtml (raw Anki templates) instead of the block lists. */
  custom: boolean;
  frontHtml: string;
  backHtml: string;
}

export interface HistoryItem {
  id: string;
  title: string;
  channel: string;
  thumbnail: string;
  position: number;
  updatedAt: number;
}
