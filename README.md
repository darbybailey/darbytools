# DarbyTools

**Take an hour back.** Eleven small tools for files, schedules, announcements and recordings. Choose a task, check the result, then save what you need. The browser processes your files locally. You can run the complete site on your computer without an account, an AI service or a build step.

## Start locally

From the root of this repository, run the following with Python 3.10 or later.

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory public
```

Open [DarbyTools on your computer](http://127.0.0.1:8765/). Stop the server with Ctrl+C. Use a modern browser. Device capture needs localhost or HTTPS. To host a copy, serve just the `public/` directory on a dedicated origin with directory indexes enabled for index.html and file listings disabled.

## Find a tool

The catalog uses the Darby Tools wordmark and dark palette, with a searchable card for each task. Search by name or try “meal plan”, “remove pauses” or “CSV”. Enter opens a single match or moves focus to the first of several results. Escape clears the search. All cards are links even with JavaScript off. The tools themselves need JavaScript.

For Audio to Video, drag an audio file onto the first area or use **Choose audio**. Add optional artwork from the same device, choose a shape, preview the clip and save the rendered video. The creator tools offer alternate color palettes including high contrast.

## Everyday tools

| Tool | What to try | Limits |
| --- | --- | --- |
| [Ask My Files](public/everyday/index.html#ask-my-files) | Search a phrase or use OR across notes and exports. See the matching passages and filenames. | Plain text, Markdown and CSV, up to 25 MiB combined. |
| [What Changed?](public/what-changed/index.html) | Try two example rosters or compare CSV snapshots. Export a JSON report with SHA-256 hashes. | Matching headers, unique IDs, at most 1 MiB and 3,000 rows per list. A missing row only indicates absence from the second list. |
| [Trim the Silence](public/everyday/index.html#trim-silence) | Shorten pauses, review the audio and save a new 44.1 kHz WAV. | Mono or stereo, up to 16 MiB and five minutes. Check for lost quiet speech and keep the original. |
| [Phone Call Helper](public/everyday/index.html#phone-call-helper) | Save a script and questions for an upcoming call. | You place the call. Omit passwords and account numbers. |
| [This Week’s Food](public/everyday/index.html#this-weeks-food) | Rotate five or seven dinners and merge repeated ingredients. | Counts ingredient mentions. Check quantities yourself. |
| [Bulletin Maker](public/everyday/index.html#bulletin-maker) | Edit a print bulletin and a script to read aloud. | Both versions are text. Save edits before leaving. |
| [Volunteer Schedule](public/everyday/index.html#volunteer-schedule) | Assign shifts and review individual reminder drafts. | Check availability and conflicts. Send messages yourself. |

## Creator previews

| Tool | What to try | Limits |
| --- | --- | --- |
| [Audio to Video](public/audio-to-video/index.html) | Pair audio with artwork, a title and a waveform. Render the three-second test tone first. | Save a WebM or MP4 if supported. Rendering takes real time. Limits are 64 MiB of audio, ten minutes and 128 MiB of output. |
| [Mic Check](public/creators/index.html#mic-check) | Record two quiet seconds followed by six seconds of speech. Inspect levels and clipping. | Requires microphone access. Level detection cannot certify recording quality. |
| [X Live Desk](public/creators/index.html#go-live-kit) | Rehearse, prepare text and record a local program. Try a five-second synthetic recording without camera or microphone access. | Local takes are limited to ten minutes. Start any real broadcast and send posts yourself through X or your encoder. |
| [X Skin](public/creators/index.html#x-skin) | Preview colors, type and sidebar settings. Inspect the [extension source and permissions](public/creators/extensions/x-skin/README.md). | Manual Chrome installation is optional. X page changes can affect the appearance. |

Keep the tab visible while recording. Stop or cancel before leaving. Use media you have permission to record and share.

## Data and permissions

- The everyday tools keep session values in memory. Reloading clears them. Download results first. CSV comparison reports contain the actual compared values.
- Creator preferences and show notes can remain in this browser after an explicit save. Clear site data on shared devices. The optional extension keeps its settings in Chrome.
- Camera, microphone and screen permission are requested after an action. A link to X can send selected draft text to X when you open it. Signing in, posting and live delivery happen outside this application.
- The application contains no analytics, hosted uploads or server-side storage. A web host can log ordinary requests for static assets. Local downloads, printing and clipboard copies remain under your control.

## Architecture and tests

The static directory links three independently navigable browser applications. The everyday tools share form and audio helpers. CSV comparison has its own standalone page. The creator tools share capture and playback code. Their document reload on tool changes disposes active resources, and their module URLs are relative so the site can run below a URL prefix.

Run the creator unit tests with Python 3.10+ and Node.js 24. This command copies the creator application to a temporary directory and discards generated evidence after the run.

```sh
python3 tests/creator_checks.py
```

The following integration tests also need Python Playwright and a compatible Chromium browser. If necessary, set the CHROMIUM environment variable to the executable path. All browser samples are synthetic. The optional media pass uses actual browser encoders and requires Web Audio, canvas capture and MediaRecorder.

```sh
python3 tests/everyday.py public/everyday
python3 tests/everyday.py public/everyday --width 390
python3 tests/compare.py
python3 tests/creator_controls.py
python3 tests/routes.py
python3 tests/routes.py --media
```

See [verification notes](TESTING.md) for coverage and remaining real-device checks.

## License

Original software is available under [Apache License 2.0](LICENSE). Locally bundled fonts retain their own licenses. See [NOTICE.md](NOTICE.md).
