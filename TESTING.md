# Verification notes

Run the commands in [README.md](README.md) with Python assertions enabled. Tests use synthetic text, lists, generated audio and browser controls. No account or real X connection is needed.

| Area | Local check | Result in Chromium or Node |
| --- | --- | --- |
| Static site | Serve under a URL prefix on loopback and reject outside requests. Check the default palette, match the JSON index, check favorites, search by task and keyboard, open all 81 pages at 320, 390 and 1280 pixels, return home, check the Audio to Video shortcut and compare the extension download with the served bytes. | Passed |
| Everyday forms and files | Fourteen checks at each of 320, 390 and 1300 pixels. Include multiple text-file queries, six-meal rotation, duplicate volunteer names, separate bulletin edits, text export and clearing the session. | Passed |
| Trim the Silence | Included in those fourteen checks. Reject invalid audio and excessive sizes. Preserve continuous audio, channel count and tones on each side of a quiet gap. | Passed |
| CSV | Select fictional examples, match records by ID, reject invalid inputs, check the output hashes and inspect the exported report. | Passed |
| Creator code | Seven suites covering capture limits, UI transitions, late permission handling, cleanup, recording failures and extension scope. | 77 checks passed |
| Audio to Video | Drop synthetic WAV and PNG files, reject a text file, remove artwork and check a long title on canvas. | Passed |
| Creator controls | Test keyboard focus, empty and edited post drafts, local timer independence, device release in a hidden tab and a late permission response. | Passed with simulated inputs |
| Browser encoders | Create and save a three-second tone video and a five-second local studio recording. Check the recording receipt against the file and verify it makes no broadcast claim. | Passed. Both sample WebMs also decoded as 1280 × 720 VP8 with 48 kHz stereo Opus. |

## Workshop and project checks

| Test files in tests/ | What the checks exercise |
| --- | --- |
| catalog.cjs, projects.py, everyday_projects.py | Compare the generated cards and JSON index. Save and reopen the workshop defaults and six everyday project types. Exclude file controls, permission prompts and transient data. |
| finder.py | Look up every exact name, common task descriptions and misspellings. Check keyboard confirmation for suggestions, favorites, categories, mobile widths, offline behavior and the static fallback. |
| handoff.py | Confirm the edited WAV in the destination, compare bytes and render a video. Test cancellation, expiry, wrong tabs, user activation, popup blocking and direct-file fallback. |
| kokeshi.py | Compare eight permissions under synthetic profiles. Verify mixed changes, unknown choices, printed text, report exports, saved projects, the 8 KiB profile limit, invalid encodings and escaped duplicate keys. No agent or outside requests are required. |
| reading_files.py | Check editable and rejected projects, exact duplicate hashes, photo lists, flash card retries, reading pace and local voice choice. |
| home.py, family.py, listening.py | Scale quantities, preserve logs, check dates, restore family charts, mask map exports, change chapters, resume a bookmark, stop speech and test timers. |
| planning.py, writing.py, production.py | Check bill totals, local calendar handling, time zones, schedules, editable drafts, song shares, large-print letters, script round trips and invalid input. |
| recordings.py, voice.py | Inspect WAV samples and channel counts, cap recordings, handle denied or late permissions, release simulated microphones and measure a known tone. |
| music.py, player.py | Inspect generated WAV and MIDI data, highlighted lyrics, shuffled and repeated playback, queue export, local file matching and malformed playlists. |
| captions.py, movies.py | Edit timed cues and compare subtitle bytes. Cancel interrupted captures, decode movies and inspect dimensions, frames and audio with ffprobe and ffmpeg when installed. |
| science.py, experiments.py | Exercise reference dates and locations, local delay, simulated microphone and motion inputs, pointer controls, listener cleanup and audio effects. |

The launch check blocks outside requests. It covers catalog navigation under a URL prefix, widths of 320, 390 and 1280 pixels, and synthetic creator captures when invoked with `--media`. The separate workshop tests load local files and use generated examples. Assertions cover selected cases. Bounds and failure cases differ by tool.

## Deployment checks

1. Preserve the host’s existing policy pages and links if replacing an existing site. The open-source catalog includes a local data explanation.
2. On the target site, use the direct link to Audio to Video. Confirm its fonts, modules and image preview load from that site. Run the tone test without personal recordings.
3. Cancel an export and switch between creator tools. Confirm the previous controls disappear, microphone and camera indicators clear and incomplete exports are unavailable.
4. With a consenting tester, try a real microphone, a camera and a screen share. Deny access and retry. Check Safari and mobile devices separately. Encoder support and memory limits vary.
5. Inspect the X Skin extension and test it in a separate browser profile. Verify settings persist, appearance resets and the page still works. The preview operates independently of a live account.
6. Check keyboard navigation, assistive technology, print layout and output quality with people who use each tool.

Real hardware including motion sensors and speech engines, live X sessions, installed extension behavior, Safari, MP4 export and human usability remain unverified. Browser widths simulate layout only.

Picture Show and Flyover Video use a frame-by-frame VP8 WebM encoder with optional stereo Opus where supported. The movie tests decode two-second portrait, landscape and Compact clips, check the last frame time and gaps between frames, and listen for audio samples at both ends of the soundtrack.

Keep the recording tab visible. On the real-time fallback, background load can cause MediaRecorder to drop frames or return no complete recording. Review the preview, then check the downloaded movie. Close busy tabs and retry with Compact selected if needed.
