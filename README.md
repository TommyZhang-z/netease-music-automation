# NetEase Music Automation 🎧

Download songs from a NetEase Music playlist by driving a real Chrome browser with Playwright.

This project clicks each song's play button in the playlist table, watches Chrome's network traffic for the signed NetEase media URL, then downloads the audio file into `downloads/`.

## What This Does ✨

- Opens NetEase Music in a Chrome instance with remote debugging enabled.
- Reuses a copied Chrome profile, so your NetEase login can carry over.
- Clicks playlist songs one by one.
- Captures media URLs like `https://m704.music.126.net/...m4a?...`.
- Downloads `1`, `10`, or `all` songs.
- Retries failed songs up to 3 times.
- Writes simple success/error logs for each run.

## Requirements 🧰

You need:

- macOS
- Google Chrome
- Node.js `>=24.15.0`
- `curl`, already available on macOS

Playwright is installed from `package.json` with `npm install`. You do not need to run `npx playwright install` for this project because the script connects to your local Google Chrome through CDP instead of launching Playwright's bundled browser.

## 1. Install Node.js 🟢

Check whether Node is installed:

```bash
node --version
```

This project runs `index.ts` directly with Node, so use Node `v24.15.0` or newer.

If that command fails or prints an older version, install a current Node.js release from:

[https://nodejs.org](https://nodejs.org)

After installing, verify:

```bash
node --version
npm --version
```

## 2. Install Project Dependencies 📦

From the project folder:

```bash
cd /Users/wentaozhang/code/netease-music-automation
npm install
```

This installs Playwright and TypeScript-related packages.

## 3. Make Sure Chrome Has Your NetEase Login 🔐

Open your normal Chrome and log in to NetEase Music:

[https://music.163.com](https://music.163.com)

The setup script copies one of your Chrome profiles into a temporary automation profile. By default it copies:

```text
~/Library/Application Support/Google/Chrome/Default
```

If your NetEase login is in a different Chrome profile, set `CHROME_SOURCE_PROFILE` when running setup:

```bash
CHROME_SOURCE_PROFILE="Profile 1" ./setup.sh
```

Common profile names are:

- `Default`
- `Profile 1`
- `Profile 2`

## 4. Prepare Chrome for Automation 🚀

Run:

```bash
./setup.sh
```

This will:

- copy your Chrome profile to `/tmp/chrome-debug-data`
- start a separate Chrome instance
- enable CDP on `127.0.0.1:9222`
- open the NetEase playlist page

You should see:

```text
Chrome is ready on http://127.0.0.1:9222
```

You can verify manually:

```bash
curl http://127.0.0.1:9222/json/version
```

## 5. Run Downloads 🎵

The command format is:

```bash
npm run start -- <count>
```

The `--` passes the value after it into the downloader script. The `<count>` value controls how many songs to download from the top of the playlist.

Download only the first song:

```bash
npm run start -- 1
```

This is the safest test run. It clicks row 1, captures that song's media URL, downloads one audio file, then exits.

Download the first 10 songs:

```bash
npm run start -- 10
```

This clicks rows 1 through 10 one by one. You can use any positive number here:

```bash
npm run start -- 25
```

Download the whole playlist:

```bash
npm run start -- all
```

This downloads every row found in the playlist table. For the current playlist, that means all 343 songs.

The script downloads sequentially. This is intentional: NetEase generates signed media URLs as each song starts playing. Each song can retry up to 3 times before the script records an error and moves to the next song.

## 6. Check Output 📁

Downloaded files are saved in:

```text
downloads/
```

Example:

```text
downloads/1-1955978156-Shut up My Moms Calling.m4a
```

Each run also creates logs:

```text
downloads/download-log-....jsonl
downloads/download-summary-....csv
```

Use the CSV file for a quick human-readable result:

```bash
open downloads/download-summary-*.csv
```

The CSV includes:

- row number
- song ID
- song name
- status
- attempts
- downloaded bytes
- output path
- error message

## 7. Clean Up 🧹

When you are done:

```bash
./cleanup.sh
```

This stops the automation Chrome instance and removes:

```text
/tmp/chrome-debug-data
```

It does not delete your real Chrome profile.

## Full Fresh Run ✅

From zero to download:

```bash
cd /Users/wentaozhang/code/netease-music-automation
npm install
./setup.sh
npm run start -- 1
./cleanup.sh
```

## Configuration ⚙️

You can override these environment variables:

```bash
CHROME_PORT=9222
CHROME_SOURCE_PROFILE="Default"
CHROME_USER_DATA_DIR="/tmp/chrome-debug-data"
PLAYLIST_URL="https://music.163.com/#/my/m/music/playlist?id=17951543594"
```

Example:

```bash
CHROME_SOURCE_PROFILE="Profile 1" PLAYLIST_URL="https://music.163.com/#/playlist?id=17951543594" ./setup.sh
```

Important: `index.ts` currently has the playlist URL and CDP endpoint configured in code. If you change `PLAYLIST_URL` in `setup.sh`, update `playlistUrl` in `index.ts` too.

## Runtime Notes 🧠

The package script is:

```json
{
  "scripts": {
    "start": "node index.ts"
  }
}
```

This project runs the Playwright automation with Node. The script connects to Chrome over CDP at `127.0.0.1:9222`.

Use `npm run start -- ...` instead of running `index.ts` directly.

## Troubleshooting 🛠️

### `connect ECONNREFUSED 127.0.0.1:9222`

Chrome is not ready for CDP. Run:

```bash
./setup.sh
curl http://127.0.0.1:9222/json/version
```

If it still fails, clean up and retry:

```bash
./cleanup.sh
./setup.sh
```

### The page opens but the script cannot find songs

Make sure the Chrome automation window is logged into NetEase and can see the playlist. If not, log in inside that automation Chrome window, then rerun:

```bash
npm run start -- 1
```

### Downloads are slow

Some media URLs download slowly. The script allows up to 240 seconds per file and retries each song up to 3 times.

### A song fails

Check the CSV summary:

```bash
open downloads/download-summary-*.csv
```

The JSONL log has more detail:

```bash
tail -n 20 downloads/download-log-*.jsonl
```

### Chrome profile is wrong

Try a different profile:

```bash
CHROME_SOURCE_PROFILE="Profile 1" ./setup.sh
```

### Port 9222 is busy

Clean up first:

```bash
./cleanup.sh
```

Or use another port, but also update `cdpEndpoint` in `index.ts`:

```bash
CHROME_PORT=9333 ./setup.sh
```

## Notes ⚠️

- Keep the automation Chrome window open while downloading.
- Do not run `index.ts` directly; use `npm run start -- 1`, `10`, or `all`.
- The signed media URLs expire, so the script captures and downloads each one immediately.
- Use this responsibly and only for content you are allowed to access.
