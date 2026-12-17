# Darby Tools

**Take an hour back.** 81 browser tools for everyday tasks. Edit recordings, turn photos into a movie, prepare a lesson or sort out next week’s calendar. Choose a task, check the result, then save what you need. The browser processes your files locally. You can run the complete site on your computer without an account, an AI service or a build step.

## Start locally

From the root of this repository, run the following with Python 3.10 or later.

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory public
```

Open [DarbyTools on your computer](http://127.0.0.1:8765/). Stop the server with Ctrl+C. Use a modern browser. For reliable access to capture and encoding features, use localhost or HTTPS. To host a copy, serve just the `public/` directory on a dedicated origin with directory indexes enabled for index.html and file listings disabled.

## Find a tool

The catalog uses the Darby Tools wordmark and dark palette, with a searchable card for each task. Search by name or try “meal plan”, “remove pauses” or “CSV”. Enter opens a single literal match or moves focus to the first of several results. If the words do not match a card directly, the catalog tries common phrases and spelling variations locally. Try “remove background hum” or “check what my agent can do”. Enter focuses a suggestion so you can review it before opening. The catalog keeps no query history. Escape clears the search. All cards are links even with JavaScript off. The tools themselves need JavaScript.

For Audio to Video, drag an audio file onto the first area or use **Choose audio**. Add optional artwork from the same device, choose a shape, preview the clip and save the rendered video. The creator tools offer alternate color palettes including high contrast.

Star a card to add it to **My tools** on this device. Filter by category or combine a category with search. Clear the filters with Escape in the search box. The [downloadable tool index](public/tools.json) lists each task, description, relative URL and local project format. It contains no user information.

## Keep your work

76 tools have **Save project** and **Open project**. Download the project before leaving the page. Reopen it in the same tool with the same version of the site. Projects are plain, unencrypted JSON files up to 4 MiB. Save finished exports separately.

- A project can include names, letters, scripts, locations, imported text, filenames, selected settings and editable drafts. Remember that synced folders, operating system services and browser extensions can have their own data policies.
- Photos, file attachments, audio and video need to be selected again. Keep originals and rendered files. Some tools save only options. For example, Ask My Files stores the query and Trim the Silence stores the pause settings.
- Audio to Video, Mic Check, X Live Desk, X Skin and What Changed? use their own downloads or preferences. They do not use the project format.
- No project starts a recording, broadcasts, pays a bill or sends a message. Check drafts and calculations before acting on them.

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

## Try a workflow

1. Open **Level My Audio** and choose **Try example**. Choose **Level my audio**, then **Open in Audio to Video**. Keep the first tab open. In the new tab choose **Use edited WAV** within two minutes. Add artwork and render a video. Add a separate subtitle file with **Captions**.
2. Use **Lesson Handout** to prepare a vocabulary activity, then open **Study Cards** with your own question and answer pairs. Practice only the ones you missed.
3. Open **Garden Notes**, log a planting and save the project. Reopen it later to add an observation and download an updated report.

The same handoff is available in eight audio editors including Clip Cutter and Noise Cleaner. It sends the edited WAV in memory after you accept it, without saving audio in a project, URL or browser storage. Changing the edit cancels a pending transfer. Keep a copy with **Save WAV**. If the browser blocks the new tab, you open the files directly from disk, or the site changes the page paths, save the WAV and choose it manually in Audio to Video.

## Review an agent’s access with Kokeshi

Open **Privacy → Kokeshi**, then choose **Try example**. A writing assistant starts with permission to draft a message. Its proposed profile would let it send messages without asking every time, among other changes. Choose **Show findings** to see the new permissions and questions to verify.

For your own comparison, choose **Clear both** and describe the current setup. Select **Copy current to proposed**, then change the requested permissions. Leave unknown levels blank until you can verify them. Save an individual Kokeshi profile (UTF-8 JSON, up to 8 KiB), a Darby project with both sides, or a review report to print or share.

Kokeshi compares eight declared permissions locally. It never contacts an agent, reads its actual settings or authorizes changes. Check exact scope separately, including destinations, file paths and spending caps. Keep credentials and raw configuration files out. Reports can disclose capabilities.

## Workshop directory

These 70 tools share a local editor and project controls. The table links point to files in this source tree. Use the local site above to run them.

| Category | Tool | What it does |
| --- | --- | --- |
| Audio | [Audiobook Ready](public/workshop.html#audiobook-ready) | Check narration against your level targets. Save the measurements and an adjusted WAV. |
| Audio | [Book to Audiobook](public/workshop.html#book-to-audiobook) | Listen to a manuscript on this device. Jump by chapter and save your place in a project. |
| Audio | [Clip Cutter](public/workshop.html#clip-cutter) | Find the loudest part of a recording or choose a start and length. Save the clip. |
| Audio | [Hold Line](public/workshop.html#hold-line) | Turn a recording into a 10, 15, 30 or 90 second loop. Preview it before you save. |
| Audio | [Level My Audio](public/workshop.html#level-audio) | Even out speech or adjust music volume. Compare the result and save a WAV. |
| Audio | [Noise Cleaner](public/workshop.html#noise-cleaner) | Reduce steady 50 or 60 Hz hum and high-frequency hiss. Compare your audio before saving. |
| Audio | [Phone Greeting](public/workshop.html#phone-greeting) | Trim the edges of a greeting and convert it to an 8 or 16 kHz mono WAV. |
| Audio | [Sermon Ready](public/workshop.html#sermon-ready) | Balance a sermon excerpt, shorten long gaps and mark reflective pauses to keep. |
| Audio | [Show on Autopilot](public/workshop.html#show-on-autopilot) | Shorten pauses and balance speech in one pass. Drop in the next episode to repeat. |
| Audio | [Speech You Can See](public/workshop.html#speech-you-can-see) | Watch a live waveform and estimate pitch and sound level. Save a summary without audio. |
| Audio | [Walk and Talk](public/workshop.html#walk-and-talk) | Time a walking voice memo and mark moments to revisit. Save your recording and timestamps. |
| Files | [Memory Keeper](public/workshop.html#memory-keeper) | Check your files for exact duplicates and save an inventory with SHA-256 hashes. |
| Files | [Paperwork Reader](public/workshop.html#paperwork-reader) | Pull possible dates, amounts and requests from pasted text, with the original line numbers. |
| Files | [Photo Sorter](public/workshop.html#photo-sorter) | Review pictures by date, name or size and choose a set to export as a list. |
| Home | [Bedtime List](public/workshop.html#bedtime-list) | Set down tomorrow’s tasks, choose what comes first and check things off in the morning. |
| Home | [Bedtime Story](public/workshop.html#bedtime-story) | Read your own story or one of three originals with an optional device voice and sleep timer. |
| Home | [Family Map Through Time](public/workshop.html#family-map-through-time) | Plot family events by date. Step through a world map and export a selected period. |
| Home | [Fan Chart](public/workshop.html#fan-chart) | Draw four generations from typed names or a GEDCOM file. Save a printable chart. |
| Home | [Garden Notes](public/workshop.html#garden-notes) | Log what you planted, record observations and see when to check each plant again. |
| Home | [Move](public/workshop.html#move) | Take a 5, 10 or 15 minute break with your own movement cues and optional spoken prompts. |
| Home | [Outside Minutes](public/workshop.html#outside-minutes) | Log time outdoors and see your seven daily totals for any week, without tracking location. |
| Home | [Recipe Card Reader](public/workshop.html#recipe-card-reader) | Scale a typed recipe and follow one step at a time, with optional on-device speech. |
| Home | [Record a Relative](public/workshop.html#record-a-relative) | Guide a short family interview with prompts. Keep a recording and a timed question list. |
| Home | [Routine Builder](public/workshop.html#routine-builder) | Turn your own steps into a timed sequence. Follow the countdown or print a plan. |
| Home | [Voice Journal](public/workshop.html#voice-journal) | Write a dated entry or record a short reflection. Save the text and audio separately. |
| Learning | [Class and Meeting Notes](public/workshop.html#class-and-meeting-notes) | Organize typed notes, decisions and questions. Group follow-up tasks by owner. |
| Learning | [Feedback Helper](public/workshop.html#feedback-helper) | Expand your own comment codes into individual feedback drafts with the marks you entered. |
| Learning | [Kids’ Read-Along](public/workshop.html#kids-read-along) | Turn a few sentences into large word buttons. Tap a word to practice it aloud. |
| Learning | [Lesson Handout](public/workshop.html#lesson-handout) | Make a study guide, a matching quiz and a separate answer key from your vocabulary list. |
| Learning | [Parent Note](public/workshop.html#parent-note) | Turn a classroom observation and a next step into a short note for a family. |
| Learning | [Read It Aloud](public/workshop.html#read-it-aloud) | Listen to pasted text one passage at a time using an available local device voice. |
| Learning | [Reading Pacer](public/workshop.html#reading-pacer) | Read in short groups of words at your own speed. Pause, step back or change the pace. |
| Learning | [Study Cards](public/workshop.html#study-cards) | Turn question and answer pairs into flash cards. Repeat the ones you missed. |
| Music | [Play an Instrument](public/workshop.html#play-an-instrument) | Learn an eight-note tune, then play and save your own melody on a one-octave keyboard. |
| Music | [Say My Name](public/workshop.html#say-my-name) | Turn the letters of a name into a melody and make a pronunciation card. |
| Music | [Shop Music](public/workshop.html#shop-music) | Play your own audio in order or shuffle it. Save the queue and reconnect your files later. |
| Music | [Sing Along](public/workshop.html#sing-along) | Fit your own words to a tune. Follow the highlighted words and save a timed lyric file. |
| Music | [Song Paperwork](public/workshop.html#song-paperwork) | Check that song splits add to 100% and make a worksheet with your registration checklist. |
| Music | [Song Starter](public/workshop.html#song-starter) | Set your words to a chord progression. Hear a backing track and download a chord sheet. |
| Music | [Sound Keyboard](public/workshop.html#sound-keyboard) | Tap a beat on eight drum pads. Swap in your own WAV sounds and save a loop. |
| Planning | [Bill Minder](public/workshop.html#bill-minder) | Build a dated checklist of one-time, weekly and monthly bills with a total for the period. |
| Planning | [Family Calendar Brief](public/workshop.html#family-calendar-brief) | Turn a local calendar file into a seven-day message with times and places. |
| Planning | [Invoice Reminders](public/workshop.html#invoice-reminders) | See which invoices need a follow-up today and prepare individual reminder drafts. |
| Planning | [Meeting Time Finder](public/workshop.html#meeting-finder) | Find overlapping hours in two time zones and save a calendar event for your chosen time. |
| Planning | [Stream on a Schedule](public/workshop.html#stream-on-a-schedule) | Prepare a run sheet, a calendar reminder and a JSON plan. You start the broadcast yourself. |
| Planning | [Workday Planner](public/workshop.html#workday-planner) | Count working days forward or backward, skipping your days off and listed holidays. |
| Privacy | [Kokeshi](public/workshop.html#kokeshi) | Compare what an AI agent can do now with the access it wants next. Save a private review. |
| Science | [Hold Still](public/workshop.html#hold-still) | Keep your phone or pointer steady for four seconds and see your game score. |
| Science | [Mars Clock](public/workshop.html#mars-clock) | Compare Earth time with Mars time at two rover landing sites and a longitude you choose. |
| Science | [Message Delay](public/workshop.html#message-delay) | Time a simulated message to the Moon or Mars. Watch it arrive here after a light-speed delay. |
| Science | [Moon Clock](public/workshop.html#moon-clock) | See the Moon’s phase, estimated rise and set times, and solar hour at Tranquility Base. |
| Science | [Shake Together](public/workshop.html#shake-together) | Take turns filling a bar with six taps or gentle tilts. Save a local score sheet. |
| Science | [Walk on the Moon](public/workshop.html#walk-on-the-moon) | See how much of Earth, the Moon and Mars you would cover with the same walk. |
| Science | [Your Voice on Mars](public/workshop.html#your-voice-on-mars) | Record a short sentence, hear a Mars sound simulation and save the result as WAV. |
| Video | [Captions](public/workshop.html#captions) | Time your own words to a clip, adjust each caption and download SRT or WebVTT files. |
| Video | [Flyover Video](public/workshop.html#flyover-video) | Animate waypoints or a GeoJSON route on a schematic grid and save a video. |
| Video | [Picture Show](public/workshop.html#picture-show) | Arrange photos, add an optional soundtrack and save a slideshow movie. |
| Writing | [A Week of Posts](public/workshop.html#a-week-of-posts) | Plan seven short posts around one offer, with prompts for your own photos. |
| Writing | [Day Off Switch](public/workshop.html#day-off-switch) | Prepare email and chat away messages, a calendar block to copy and a sign-off checklist. |
| Writing | [Escape Plan](public/workshop.html#escape-plan) | Turn one repeated chore into a reusable checklist or a brief for an assistant. |
| Writing | [Let It Go](public/workshop.html#let-it-go) | Sort a private list into next steps, later tasks and requests for help. Leave dropped items out. |
| Writing | [Post Everywhere](public/workshop.html#post-everywhere) | Adapt one announcement for a short post, a longer caption and an email. Copy them yourself. |
| Writing | [Reply Helper](public/workshop.html#reply-helper) | Accept, decline, ask a question or buy time with a short, editable reply. |
| Writing | [Review Replies](public/workshop.html#review-replies) | Draft a public thank-you or service follow-up using one detail you choose to share. |
| Writing | [Script Desk](public/workshop.html#script-desk) | Edit a Fountain screenplay, jump to scenes, count words and save a local .fountain file. |
| Writing | [Show Notes](public/workshop.html#show-notes) | Format episode notes and check that your chapter times fit the recording. |
| Writing | [Speak a Letter](public/workshop.html#speak-a-letter) | Type or use your keyboard’s dictation. Edit a letter and print it in regular or large type. |
| Writing | [Story Starter](public/workshop.html#story-starter) | Put life events in order, keep sources beside them and prepare family interview questions. |
| Writing | [Voicemail List](public/workshop.html#voicemail-list) | Turn typed message slips into a callback queue using the priorities you assign. |
| Writing | [Write Like Me](public/workshop.html#write-like-me) | Measure sentence and paragraph length in your writing and make an editable style guide. |

## What to expect

- Audio editors work with short recordings up to five minutes and 32 MiB. Keep the original. Reducing hum, changing levels or cutting pauses may change speech and music. The narration check measures your selected targets.
- Picture Show and Flyover Video render up to 90 seconds and 64 MiB. When supported, WebCodecs generates 12 frames per second of video with an optional stereo soundtrack. Your browser may take longer than playback to finish. Other browsers and long soundtracks use real-time MediaRecorder capture. Keep the tab visible. Choose Compact for smaller devices. Review the downloaded movie for missing frames and listen to the soundtrack. Flyover uses a coordinate grid and estimated distances. Captions needs text and timing supplied by you.
- Book to Audiobook reads text aloud with an installed local voice. It produces no audio file. Read-aloud controls use only voices the browser reports as local. Keyboard dictation is a separate device service. Type if you want to avoid it.
- Voice Journal records up to five minutes. Walk and Talk and Record a Relative allow ten minutes. Recordings also stop at 16 MiB. Ask everyone involved before recording. The live pitch tool saves measurements only.
- Family Map Through Time uses a schematic map. Its default sharing option rounds coordinates and omits labels. A private project can contain exact locations. Fan Chart reads a subset of GEDCOM. Check relationships against your records.
- Calendar imports flag unsupported recurrence and time formats. Time-zone results depend on the browser. Science tools use approximate educational models. Motion games accept taps or pointer input on devices without motion access.

## Data and permissions

- The everyday tools keep unsaved values in memory. The catalog stores the identifiers of tools you star in local browser storage. CSV comparison reports contain the actual compared values.
- Creator preferences and show notes can remain in this browser after an explicit save. Clear site data on shared devices. The optional extension keeps its settings in Chrome.
- Camera, microphone and screen permission are requested after an action. A link to X can send selected draft text to X when you open it. Signing in, posting and live delivery happen outside this application.
- The application contains no analytics, hosted uploads or server-side storage. A web host can log ordinary requests for static assets. Local downloads, printing and clipboard copies remain under your control.

## Architecture and tests

The static catalog links the workshop, everyday, comparison and creator pages. The workshop runs one tool per document. It uses relative scripts and a content security policy that blocks outbound connections. The everyday tools share form and audio helpers. CSV comparison has its own standalone page. The creator tools share capture and playback code. Their document reload on tool changes disposes active resources, and their module URLs are relative so the site can run below a URL prefix.

Add workshop tools with `Darby.add` or `Darby.form` in a local script referenced from [workshop.html](public/workshop.html). Use an explicit name, short task description, category and stable ID. Mark transient controls with `data-skip`, avoid serializing permissions, and register cleanup for streams, listeners and timers. Run `node tests/catalog.cjs --write` to regenerate the workshop cards and JSON directory, then `node tests/catalog.cjs` to check both outputs.

Run the creator unit tests with Python 3.10+ and Node.js 24. This command copies the creator application to a temporary directory and discards generated evidence after the run.

```sh
node tests/catalog.cjs
python3 tests/creator_checks.py
```

The following integration tests also need Python Playwright and a compatible Chromium browser. If necessary, set the CHROMIUM environment variable to the executable path. All browser samples are synthetic. The optional media pass uses actual browser encoders and requires Web Audio, canvas capture and MediaRecorder.

```sh
python3 tests/everyday.py public/everyday --width 320
python3 tests/everyday.py public/everyday --width 1300
python3 tests/everyday.py public/everyday --width 390
python3 tests/compare.py
python3 tests/creator_controls.py
python3 tests/finder.py
python3 tests/handoff.py
python3 tests/routes.py --media
for suite in everyday_projects projects kokeshi reading_files home family planning writing production recordings music player listening captions science experiments voice movies
do
  python3 "tests/$suite.py" || exit 1
done
```

Run media checks one at a time on an idle machine. Install ffprobe and ffmpeg for the extra movie frame and soundtrack checks. See [verification notes](TESTING.md) for coverage and remaining real-device checks.

## License

Original software is available under [Apache License 2.0](LICENSE). The embedded Kokeshi permission engine retains its MIT license. Locally bundled fonts retain their own licenses. See [NOTICE.md](NOTICE.md).
