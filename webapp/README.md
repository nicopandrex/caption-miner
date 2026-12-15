# Caption Miner (web app)

A phone-friendly web app for mining Chinese from YouTube:

- **Search YouTube** inside the app (or paste a link) and watch in an embedded player.
- **Captions under the video**: the current line in large type with pinyin, an
  English line (shown, blurred until tapped, or hidden), and the full
  transcript scrolling along. Tap a line's time to jump there.
- **Tap any word** for its pinyin, CC-CEDICT definitions and a breakdown by character.
- **Cloze cards**: pick the words to hide. Adjacent words become one blank,
  the card can take in the line before or after, and blanks can be separate
  cards (c1, c2…) or all on one card, with optional pinyin or meaning hints.
- **Send to AnkiMobile** with one tap, or export a text file for desktop Anki.
- Learner controls: previous/replay/next line, 0.75× and 0.5× speed, and
  **Auto-pause** at the end of every line.

Cards, settings and watch history are kept in the phone's browser storage.
Settings → Backup exports them.

## How it works

```
iPhone (home-screen web app)            Your computer (this server)
├─ YouTube embed (plays the video)      ├─ /api/search      YouTube search (unofficial, youtubei.js)
├─ captions + transcript UI      ⇄      ├─ /api/transcript  caption tracks → lines, words, pinyin, English
├─ cloze builder                        ├─ /api/lookup      CC-CEDICT lookups
└─ anki://…addnote → AnkiMobile         └─ serves the app itself
```

The YouTube embed is a sealed frame: the app can play, pause and seek it and
read the time, nothing more. So the server fetches the captions, and the app
draws them below the video, timed against the player.

Word splitting uses jieba, and any word that isn't in CC-CEDICT is split
further into dictionary words or single characters, so every tappable word has
a definition. Pinyin is read over the whole line so characters with several
readings come out right (银**行** háng vs **行**走 xíng). The dictionary is the
extension's `extension/public/cedict.json`, read by the server, so the phone
never downloads the 20 MB file.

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

### Why it must run on your computer

YouTube blocks caption downloads from cloud servers ("Sign in to confirm you're
not a bot"). From a home internet connection they normally work. If you still
get that message:

1. Install [yt-dlp](https://github.com/yt-dlp/yt-dlp) (`brew install yt-dlp` or
   `pip install yt-dlp`). The server tries it automatically when its built-in
   method fails.
2. If that's blocked too, export your YouTube cookies to a `cookies.txt` file
   ([how](https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies))
   and start the server with `YT_COOKIES_FILE=/path/to/cookies.txt npm start`.

## On your iPhone

1. Connect to the same Wi-Fi as the computer, open the "On your phone" address
   in **Safari**.
2. Tap **Share → Add to Home Screen**. It opens full screen from then on.
3. In the app, open **Settings → AnkiMobile**, set the deck, and tap **Send a
   test card to AnkiMobile**. AnkiMobile opens and adds it. Make sure the deck
   exists in AnkiMobile first.

### Using it away from home (and getting HTTPS)

Install [Tailscale](https://tailscale.com) (free) on the computer and the
iPhone, then on the computer:

```bash
tailscale serve --bg 8787
```

It gives you an `https://<computer>.<tailnet>.ts.net` address that works from
anywhere your phone has internet, as long as the computer is on. Add *that*
address to the home screen instead. Over HTTPS the app also caches itself, so
it opens instantly.

## Cards and Anki

The defaults fit Anki's built-in **Cloze** note type:

| Field        | Gets                                                                 |
|--------------|----------------------------------------------------------------------|
| `Text`       | the sentence with blanks: `我最{{c1::喜欢}}吃{{c2::饺子}}。`          |
| `Back Extra` | sentence pinyin, English, each hidden word's pinyin and meanings, notes, and a link back to that second of the video |

If you use your own cloze note type, put its exact name and field names in
Settings. Cards are tagged `caption-miner` (changeable).

**Send to Anki** opens AnkiMobile's add-note link. AnkiMobile adds the card
and stays open; tap "◀ Miner" at the top left to come back. Cards you save
without sending wait in the **Cards** tab, and **Export … for desktop Anki**
writes a tab-separated file that desktop Anki imports with deck, note type and
fields already set (File → Import).

The AnkiMobile link carries text only, so cards have no audio clip yet.

## Development

```bash
npm run dev          # API on :8787 with auto-reload + Vite on :5173 (open :5173)
npm test             # unit tests: caption parsing/alignment, segmentation, cloze/Anki output
npm run typecheck
CM_FAKE_CAPTIONS=1 npm start   # every video gets a built-in demo transcript (for working where YouTube blocks captions)
```

| Path | What |
|---|---|
| `server/youtube.ts` | search + caption tracks. Tries youtubei.js clients (iOS, Android, mobile web, web, TV), then YouTube's transcript panel, then yt-dlp |
| `server/captions.ts` | json3 parsing, track choice (manual simplified Chinese first), English alignment by overlap, merging auto-caption fragments |
| `server/chinese.ts` | jieba + dictionary re-split, contextual pinyin, CC-CEDICT |
| `src/lib/cloze.ts` | cloze text, Back Extra HTML, AnkiMobile URL, TSV export |
| `src/lib/player.ts` | YouTube IFrame API wrapper |
| `src/pages/WatchPage.tsx` | player, current line, controls, transcript |
| `src/components/CardBuilder.tsx` | the cloze builder |

Search and captions use YouTube's internal API, not the official one. When
YouTube changes something, `npm update youtubei.js` (and updating yt-dlp)
usually fixes it.
