"""Exercise the audio tools through their offline UI using synthetic WAV files."""
import array
import io
import json
import math
import os
from pathlib import Path
import sys
import wave

from playwright.sync_api import expect, sync_playwright

SITE = (Path(__file__).resolve().parents[1] / "public" / "workshop.html").as_uri()
RATE = 44100


def make_wav(signal, duration=1, rate=RATE):
    data = io.BytesIO()
    with wave.open(data, "wb") as out:
        out.setparams((1, 2, rate, 0, "NONE", ""))
        samples = array.array("h", (int(32767 * signal(i / rate)) for i in range(int(duration * rate))))
        if sys.byteorder == "big":
            samples.byteswap()
        out.writeframes(samples.tobytes())
    return data.getvalue()


def rms(samples):
    return math.sqrt(sum(s * s for s in samples) / len(samples)) / 32768


def strength(samples, hz):
    # Magnitude at one exact frequency over a whole number of cycles.
    return abs(sum(x * complex(math.cos(i * hz * math.tau / RATE), math.sin(i * hz * math.tau / RATE))
                   for i, x in enumerate(samples))) * 2 / len(samples) / 32768


def saved_audio(page, rate=RATE):
    with page.expect_download() as event:
        page.get_by_role("button", name="Save WAV", exact=True).click()
    raw = event.value.path().read_bytes()
    with wave.open(io.BytesIO(raw)) as audio:
        assert audio.getframerate() == rate and audio.getsampwidth() == 2
        channels = audio.getnchannels()
        samples = array.array("h")
        samples.frombytes(audio.readframes(audio.getnframes()))
        if sys.byteorder == "big":
            samples.byteswap()
        return [samples[c::channels] for c in range(channels)]


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM") or None)
        page = browser.new_page(viewport={"width": 1280, "height": 860})
        page.set_default_timeout(10000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        def restrict(route):
            if route.request.url.startswith(("file:", "blob:", "data:")):
                return route.continue_()
            errors.append("External request")
            route.abort()

        page.route("**/*", restrict)
        source = page.locator("#audio-source")
        status = page.locator("#workspace .status")
        preview = page.locator("#output audio")
        result = page.locator("#output")
        tools = {
            "level-audio": "Level my audio", "show-on-autopilot": "Trim and level",
            "clip-cutter": "Cut my clip", "noise-cleaner": "Clean my audio",
            "audiobook-ready": "Measure and adjust", "sermon-ready": "Prepare excerpt",
            "hold-line": "Make a loop", "phone-greeting": "Convert greeting"
        }

        def button(label):
            return page.get_by_role("button", name=label, exact=True)

        def run():
            button(tools[tool]).click()

        def load(raw):
            source.set_input_files({"name": "synthetic.wav", "mimeType": "audio/wav", "buffer": raw})

        for tool in tools:
            page.goto(SITE + "#" + tool)
            source.wait_for()
            run()
            expect(status).to_contain_text("Choose a recording")
            button("Try example").click()
            if tool != "show-on-autopilot":
                run()
            expect(preview).to_be_visible()
            expect(result).to_contain_text("Mono" if tool == "phone-greeting" else "Stereo")
            for width in (320, 390, 1280):
                page.set_viewport_size({"width": width, "height": 860})
                assert page.evaluate("document.documentElement.scrollWidth") <= width, (tool, width)
            tracks = saved_audio(page, 8000 if tool == "phone-greeting" else RATE)
            left = tracks[0]
            assert max(map(abs, left)) < 32767
            if tool == "phone-greeting":
                assert len(tracks) == 1
            else:
                _, right = tracks
                assert len(left) == len(right)
            if tool == "level-audio":
                assert len(left) == RATE * 12
                assert max(map(abs, left)) < 32768 * .892
                # The example starts with an 18 dB difference between quiet and loud.
                assert rms(left[7*RATE:9*RATE]) < 3 * rms(left[RATE:2*RATE])
                assert abs(rms(left) / rms(right) - 4 / 3) < .001
                page.select_option("#level-preset", "music")
                expect(preview).to_have_count(0)
                run()
                raw, _ = saved_audio(page)
                assert rms(raw[7*RATE:9*RATE]) > 6 * rms(raw[RATE:2*RATE])
                load(make_wav(lambda t: 0, rate=8000))
                run()
                expect(status).to_contain_text("silent")
                expect(preview).to_have_count(0)
                load(b"invalid")
                run()
                expect(status).to_contain_text("decoded")
                expect(preview).to_have_count(0)
                load(make_wav(lambda t: .02 * math.sin(440 * math.tau * t), duration=301, rate=8000))
                run()
                expect(status).to_contain_text("five minutes")
            elif tool == "show-on-autopilot":
                assert RATE * 8 < len(left) < RATE * 10
                page.select_option("#pace", "quick")
                expect(preview).to_have_count(0)
                run()
                tight, _ = saved_audio(page)
                assert len(tight) < len(left)
                page.locator("#project summary").click()
                with page.expect_download() as event:
                    page.click("#save-project")
                raw = event.value.path().read_bytes()
                data = json.loads(raw)
                assert data["fields"] == {"pace": "quick", "level-preset": "voice"}
                assert b"Example tones" not in raw
                page.select_option("#pace", "normal")
                page.locator("#open-project").set_input_files({
                    "name": "audio.darby.json", "mimeType": "application/json", "buffer": raw
                })
                expect(page.locator("#project-status")).to_contain_text("opened")
                expect(page.locator("#pace")).to_have_value("quick")
                expect(preview).to_have_count(0)
                # A fresh file runs automatically with the saved settings, even after import.
                load(make_wav(lambda t: .05 * math.sin(math.tau * 440 * t), rate=22050))
                mono, = saved_audio(page)
                assert len(mono) == RATE
                assert .12 < rms(mono) < .13
            elif tool == "clip-cutter":
                assert len(left) == 5 * RATE
                assert rms(left) > .14
                page.fill("#clip-start", "1")
                page.fill("#clip-length", "1.5")
                run()
                manual, _ = saved_audio(page)
                assert len(manual) == int(RATE * 1.5)
                assert rms(manual) < .04
                page.fill("#clip-start", "20")
                run()
                expect(status).to_contain_text("inside the recording")
                expect(preview).to_have_count(0)
                page.fill("#clip-length", "1")
                button("Find automatically").click()
                load(make_wav(lambda t: (.008 if t < 1 else .3) * math.sin(math.tau * 220 * t), duration=2))
                run()
                picked, = saved_audio(page)
                assert len(picked) == RATE and rms(picked) > .2
                expect(result).to_contain_text("from 1.00 s to 2.00 s")
            elif tool == "noise-cleaner":
                assert len(left) == RATE * 12
                load(make_wav(lambda t: sum(.15 * math.sin(math.tau * f * t) for f in (60, 500, 16000))))
                run()
                clean, = saved_audio(page)
                segment = clean[RATE // 2:]
                assert strength(segment, 60) < .002
                assert .14 < strength(segment, 500) < .16
                assert strength(segment, 16000) < .03
                page.select_option("#hum", "0")
                page.select_option("#hiss", "0")
                run()
                expect(status).to_contain_text("Choose a hum filter")
                expect(preview).to_have_count(0)
            elif tool == "audiobook-ready":
                assert abs(math.hypot(rms(left), rms(right)) / math.sqrt(2) - .1) < .001
                assert max(map(abs, left)) < 32768 * 10 ** (-3.5 / 20) + 2
                with page.expect_download() as event:
                    button("Save measurements").click()
                assert "Whole-file RMS" in event.value.path().read_text()
                page.fill("#chapter-peak", "-12")
                run()
                limited, _ = saved_audio(page)
                assert max(map(abs, limited)) < 32768 * 10 ** (-12 / 20) + 2
                expect(result).to_contain_text("Target out of reach")
            elif tool == "sermon-ready":
                assert 10 * RATE < len(left) < 11 * RATE
                with page.expect_download() as event:
                    button("Save edit list").click()
                assert "Recording edit list" in event.value.path().read_text()
                page.fill("#keep-pauses", "5")
                run()
                uncut, _ = saved_audio(page)
                assert len(uncut) == RATE * 12
                expect(result).to_contain_text("Marked gaps preserved · 1")
                page.fill("#keep-pauses", "not a number")
                run()
                expect(status).to_contain_text("Enter seconds")
            elif tool == "hold-line":
                assert len(left) == RATE * 15
                assert rms(left[13*RATE:]) > .02
                page.select_option("#loop-fill", "silence")
                run()
                padded, _ = saved_audio(page)
                assert len(padded) == RATE * 15
                assert max(map(abs, padded[12*RATE:])) <= 1
                page.select_option("#loop-length", "10")
                run()
                shorter, _ = saved_audio(page)
                assert len(shorter) == RATE * 10
            elif tool == "phone-greeting":
                assert 11 * 8000 < len(left) <= 12 * 8000
                page.select_option("#phone-rate", "16000")
                run()
                wide, = saved_audio(page, 16000)
                assert abs(len(wide) - 2 * len(left)) <= 1
                assert abs(max(map(abs, wide)) / 32768 - 10 ** (-3 / 20)) < .001
                load(make_wav(lambda t: .1 * math.sin(math.tau * 220 * t)))
                page.select_option("#phone-mix", "right")
                run()
                expect(status).to_contain_text("no separate right channel")
            button("Remove file").click()
            expect(preview).to_have_count(0)
            expect(page.locator("#workspace audio")).to_be_hidden()
            print(tool, "passed")
        browser.close()
        assert not errors, errors


if __name__ == "__main__":
    main()
