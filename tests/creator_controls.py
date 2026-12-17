"""Local Chromium regressions. Synthetic tracks only. No devices or X session."""
import os
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

if not __debug__:
    raise SystemExit("Run with Python assertions enabled.")

studio = (Path(__file__).resolve().parents[1] / "public/creators/index.html").as_uri()
errors = []


def local_only(route):
    if route.request.url.startswith(("file:", "data:", "blob:")):
        route.continue_()
    else:
        errors.append("Unexpected external request")
        route.abort()


def keyboard(page):
    page.locator('a[href="#looks"]').first.press("Enter")
    expect(page.locator("#looksTitle")).to_be_focused()
    page.keyboard.press("Tab")
    assert page.evaluate("document.activeElement.closest('#looks') !== null")
    page.locator(".desk-bar").press("Enter")
    expect(page.locator("#clock h2")).to_be_focused()
    page.keyboard.press("Tab")
    assert page.evaluate("document.activeElement.closest('#clock') !== null")
    print("Colors and clock keyboard targets passed")


def drafts(page):
    page.get_by_text("I am live", exact=True).click()
    draft = page.locator("#post-live")
    link = draft.locator("a")
    expect(draft).to_be_visible()
    assert link.get_attribute("href") is None
    assert draft.locator("button:enabled").count() == 0
    draft.locator("textarea").fill("A title & a question?")
    params = parse_qs(urlsplit(link.get_attribute("href")).query)
    assert params["text"] == ["A title & a question?"]
    assert draft.locator("button:enabled").count() >= 1
    draft.locator("textarea").fill("  ")
    assert link.get_attribute("href") is None
    assert draft.locator("button:enabled").count() == 0
    page.get_by_text("I have ended", exact=True).click()
    assert page.locator("#post-after a").get_attribute("href") is None
    print("Blank posts, edited text and independent timer passed")


def sources(page):
    # Override all device entry points before clicking any source controls.
    page.evaluate("""() => {
        const ac = new AudioContext();
        const video = () => document.createElement('canvas').captureStream(1);
        const audio = () => ac.createMediaStreamDestination().stream;
        const tracks = window.testTracks = [];
        const record = stream => {tracks.push(...stream.getTracks()); return stream};
        Object.defineProperty(navigator, 'mediaDevices', {value:{
            getUserMedia: async opts => record(opts.video ? video() : audio()),
            getDisplayMedia: () => new Promise(resolve => {
                window.grantScreen = () => resolve(record(video()));
            })
        }});
        window.setHidden = hidden => {
            Object.defineProperty(document,'hidden',{configurable:true,value:hidden});
            document.dispatchEvent(new Event('visibilitychange'));
        };
    }""")
    page.get_by_text("Turn camera on or off", exact=True).click()
    page.get_by_text("Turn microphone on or off", exact=True).click()
    page.get_by_text("Microphone is in the program mix.", exact=False).wait_for()
    assert page.evaluate("testTracks.map(t=>t.readyState)") == ["live", "live"]
    page.get_by_text("Choose a screen or tab", exact=True).click()
    # The late grant arrives after visibility has returned. The old request must
    # stay invalid even though the document is now visible again.
    states = page.evaluate("""async () => {
        setHidden(true); setHidden(false); grantScreen();
        await new Promise(resolve => requestAnimationFrame(resolve));
        return testTracks.map(t=>t.readyState);
    }""")
    assert states == ["ended", "ended", "ended"], states
    print("Studio device release and late permission cleanup passed")


def wrapping(page):
    page.goto(studio + "#audio-to-video")
    title = page.get_by_label("Video title", exact=True)
    title.wait_for()
    page.evaluate("""() => {
        window.textRuns=[];
        const ctx = document.querySelector('#tool canvas').getContext('2d');
        const original = ctx.fillText.bind(ctx);
        ctx.fillText = (...args) => {textRuns.push(args[0]); original(...args)};
    }""")
    sample = "A guide to ten remarkable places you can visit in South Carolina this December"
    title.fill(sample)
    assert sample in page.evaluate("textRuns.join(' ')")
    print("Multi-line video title passed")


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
    page = browser.new_page()
    page.set_default_timeout(6000)
    page.route("**/*", local_only)
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(studio + "#go-live-kit")
    page.get_by_text("Program studio", exact=True).wait_for()
    keyboard(page)
    drafts(page)
    sources(page)
    wrapping(page)
    browser.close()
    assert not errors, errors
