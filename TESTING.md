# Verification notes

Run the commands in [README.md](README.md) with Python assertions enabled. Tests use synthetic text, lists, generated audio and browser controls. No account or real X connection is needed.

| Area | Local check | Result in Chromium or Node |
| --- | --- | --- |
| Static site | Serve under a URL prefix on loopback and reject outside requests. Check the default palette, search by task and keyboard, open all eleven pages at 320, 390 and 1280 pixels, return home, check the Audio to Video shortcut and compare the extension download with the served bytes. | Passed |
| Everyday forms and files | Fourteen checks at each of 320, 390 and 1300 pixels. Include multiple text-file queries, six-meal rotation, duplicate volunteer names, separate bulletin edits, text export and clearing the session. | Passed |
| Trim the Silence | Included in those fourteen checks. Reject invalid audio and excessive sizes. Preserve continuous audio, channel count and tones on each side of a quiet gap. | Passed |
| CSV | Select fictional examples, match records by ID, reject invalid inputs, check the output hashes and inspect the exported report. | Passed |
| Creator code | Seven suites covering capture limits, UI transitions, late permission handling, cleanup, recording failures and extension scope. | 77 checks passed |
| Audio to Video | Drop synthetic WAV and PNG files, reject a text file, remove artwork and check a long title on canvas. | Passed |
| Creator controls | Test keyboard focus, empty and edited post drafts, local timer independence, device release in a hidden tab and a late permission response. | Passed with simulated inputs |
| Browser encoders | Create and save a three-second tone video and a five-second local studio recording. Check the recording receipt against the file and verify it makes no broadcast claim. | Passed. Both sample WebMs also decoded as 1280 × 720 VP8 with 48 kHz stereo Opus. |

## Deployment checks

1. Preserve the host’s existing policy pages and links if replacing an existing site. The open-source catalog includes a local data explanation.
2. On the target site, use the direct link to Audio to Video. Confirm its fonts, modules and image preview load from that site. Run the tone test without personal recordings.
3. Cancel an export and switch between creator tools. Confirm the previous controls disappear, microphone and camera indicators clear and incomplete exports are unavailable.
4. With a consenting tester, try a real microphone, a camera and a screen share. Deny access and retry. Check Safari and mobile devices separately. Encoder support and memory limits vary.
5. Inspect the X Skin extension and test it in a separate browser profile. Verify settings persist, appearance resets and the page still works. The preview operates independently of a live account.
6. Check keyboard navigation, assistive technology, print layout and output quality with people who use each tool.

Real hardware, live X sessions, installed extension behavior, Safari, MP4 export and human usability remain unverified. Browser widths simulate layout only.
