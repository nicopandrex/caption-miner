# Caption Miner (web app)

A phone-friendly web app for mining Chinese from YouTube, with its own card
deck that you export to Anki.

- **Search YouTube** inside the app (or paste a link) and watch it.
- **Captions under the video** (beside it in landscape): the current line in
  large type with pinyin, an English line (shown, blurred until tapped, or
  hidden), and the full transcript scrolling along. Tap a line's time to jump
  there.
- **Tap any word** for its pinyin, CC-CEDICT definitions and a breakdown by character.
- **Cloze cards with audio**: make a card from a word or a whole line. The
  card keeps a clip of that moment of the video's audio.
- **Your own deck in the app**: edit every card, re-cut its audio, choose what
  goes on the front and back, flip through them, then **export an Anki
  package (.apkg)** to practise in Anki.
- Learner controls: previous/replay/next line, 0.75× and 0.5× speed, and
  **Auto-pause** at the end of every line.

## The default card

Tap a word, then **Make a card with this word**:

| Front | Back |
|---|---|
| a picture from the video at that moment | the same picture |
| 老板，这个**[how much?]**钱一斤？ | 老板，这个**多少**钱一斤？ |
|  | 多少 · duōshǎo |
|  | *how much; how many* (the word's or phrase's meaning) |
|  | ▶ the audio clip (plays by itself) |
|  | *Boss, how much is this per jin?* |
|  | the video and time it came from |

The hint in the blank is the word's English meaning (one meaning for the
whole phrase when you blank several words). Change it before saving, or later
in the card editor. The meaning on the back is editable the same way: the
builder's **Word meaning** box, or the Meaning field in the editor. You can blank several words (each becomes its own
card, c1, c2…, or all on one card) and take in the line before or after.

## Set up (on your computer)

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
cd webapp
npm install
npm run serve        # builds the app, then starts the server on port 8787
```

It prints the addresses to use:

```
Caption Miner is running.
  On this computer: http://localhost:8787
  On your phone (same Wi-Fi): http://192.168.1.23:8787
```

Keep it running while you use the app. Next time, `npm start` starts it
without rebuilding.

**yt-dlp and ffmpeg.** Audio clips and downloaded videos use
[yt-dlp](https://github.com/yt-dlp/yt-dlp) and ffmpeg. ffmpeg comes with
`npm install`. yt-dlp is used from your PATH if it's a current version
(2025.11 or later); otherwise the server downloads the latest release into
`webapp/bin/` and updates that copy each time it starts, since YouTube breaks
old versions every few weeks.

**Where things are kept.** Cards, the card layout and audio clips live in
`webapp/data/` (`store.json` and `media/`). Back that folder up if you care
about your cards. Downloaded audio and video are cached in `data/cache/`;
Settings shows its size and can clear it. Settings and watch history stay in
the phone's browser.

### If YouTube says "Sign in to confirm you're not a bot"

YouTube blocks cloud servers, which is why this runs on your computer. From a
home connection it normally works. If it still happens, export your YouTube
cookies to a `cookies.txt` file
([how](https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies))
and start the server with

```bash
YT_COOKIES_FILE=/path/to/cookies.txt npm start
# Windows PowerShell:  $env:YT_COOKIES_FILE="C:\path\cookies.txt"; npm start
```

## On your iPhone

1. Connect to the same Wi-Fi as the computer and open the "On your phone"
   address in **Safari**.
2. Tap **Share → Add to Home Screen**. It opens full screen from then on.

Using it away from home: install [Tailscale](https://tailscale.com) (free) on
the computer and the iPhone, then run `tailscale serve --bg 8787` on the
computer. It gives you an `https://<computer>.<tailnet>.ts.net` address that
works wherever your phone has internet, as long as the computer is on. Add
*that* address to the home screen instead. Over HTTPS the app also caches
itself and can hand exports straight to the share sheet.

## Playback: YouTube player or downloaded copy

Videos play in YouTube's embedded player by default. Some uploaders (often
music labels and TV channels) don't allow their videos to play outside
YouTube. When that happens the app switches by itself to a **downloaded
copy**: the server fetches the video (720p at most) with yt-dlp, shows the
progress, and plays it in the app with the same captions, controls and
auto-pause.

The **⬇ / YT** button at the top of the watch page switches by hand, and
the Player setting (Settings → Watching) can make downloaded copies the default.

## Cards and Anki

**Cards tab.** Every card you've made, by deck, marked once exported. Tap one
to edit it: preview the front and back (each blank's card separately), change
any field or the deck, nudge the audio clip's start and end by a quarter
second and re-cut it, retake the picture a second earlier or later (or
remove it), or delete the card.

**Pictures.** Each new card gets a still from the middle of its line. If the
video was downloaded, the frame comes from that file; otherwise ffmpeg reads
just that moment from YouTube's stream, without downloading the video. Cards
made before pictures existed get one from the editor's **Add picture**.

**Layout** (Cards → Layout). Choose what's on the front and on the back:
add, remove and reorder blocks (picture, sentence with blank, word, word
pinyin, word meaning, sentence pinyin, English, audio, notes, video link,
divider), or
switch to HTML and write the Anki templates yourself. The styling (CSS) is
editable too, with a live preview. The layout goes into the exported note
type, so Anki shows the cards just like the app does.

**Review** (Cards → Review). Flip through a deck in the app.

**Export.** Cards → Export to Anki makes an `.apkg` file: just the cards you haven't
exported yet, or all of them, for one deck or all decks.

- **iPhone (AnkiMobile):** the share sheet opens (over HTTPS), so pick
  AnkiMobile. Over plain http the file goes to Downloads: open it from the
  Files app and share it to AnkiMobile.
- **Computer:** double-click the file (or File → Import in Anki), then sync.

The deck is created if it doesn't exist. The note type is called **Caption
Miner Cloze**. Exporting a card again updates its note in Anki rather than
adding a duplicate, so it's safe to fix a card and re-export it. Your review
history in Anki is kept.

Pictures added an **Image** field to the note type. If you imported cards
before that, tick **Merge note types** in Anki's import options once, so the
existing note type gains the field. Without it, Anki leaves your existing
cards alone and puts new ones under a second note type, "Caption Miner
Cloze+".

## Development

```bash
npm run dev          # API on :8787 with auto-reload + Vite on :5173 (open :5173)
npm test             # unit tests: captions, segmentation, pinyin, card fields, layouts, .apkg export
npm run typecheck
CM_FAKE_CAPTIONS=1 npm start   # demo transcript, test audio and video for every video (works where YouTube blocks you)
```

Environment variables: `PORT` (8787), `HOST`, `CM_DATA_DIR` (default
`webapp/data`), `YT_DLP` (path to yt-dlp), `FFMPEG`, `YT_COOKIES_FILE`,
`YT_COOKIE`, `CEDICT_PATH`.

| Path | What |
|---|---|
| `server/youtube.ts` | search + caption tracks. Tries youtubei.js clients (iOS, Android, mobile web, web, TV), then YouTube's transcript panel, then yt-dlp |
| `server/captions.ts` | json3 parsing, track choice (manual simplified Chinese first), English alignment by overlap, merging auto-caption fragments |
| `server/chinese.ts` | jieba + dictionary re-split, pinyin, CC-CEDICT |
| `server/tools.ts` | finding or downloading yt-dlp, ffmpeg |
| `server/media.ts` | audio download + clip cutting, local video download with progress |
| `server/store.ts` | cards and layout in `data/store.json` |
| `server/anki.ts` | `.apkg` builder (Anki collection in SQLite, zipped with media) |
| `src/lib/card-fields.ts` | cloze text and every card field |
| `src/lib/layout.ts` | front/back layouts → Anki templates, and the in-app renderer |
| `src/lib/player.ts` | the YouTube IFrame API and local `<video>` players |
| `src/pages/` | watch, cards, card editor, layout, review, settings |

Search and captions use YouTube's internal API, not the official one. When
YouTube changes something, `npm update youtubei.js` and a newer yt-dlp
usually fix it.
