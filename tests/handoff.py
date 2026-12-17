"""Exercise local, one-use WAV transfers with synthetic tones in Chromium."""
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

if not __debug__:
    raise SystemExit("Enable assertions for this test.")
ROOT = Path(__file__).resolve().parents[1] / 'public'


class Local(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *_):
        pass


def button(page, label):
    return page.get_by_role('button', name=label, exact=True)


def example(page, site, name='level-audio', action='Level my audio'):
    page.goto(site + '/workshop.html#' + name)
    page.locator('#audio-source').wait_for(state='attached')
    button(page, 'Try example').click()
    if action:
        button(page, action).click()
    expect(page.locator('#output audio')).to_be_visible()
    return button(page, 'Open in Audio to Video')


with ThreadingHTTPServer(('127.0.0.1', 0), Local) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    origin = 'http://127.0.0.1:' + str(server.server_port)
    problems = []
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
    context = browser.new_context(viewport={'width': 390, 'height': 840})
    context.set_default_timeout(12000)

    def restrict(route):
        req = route.request
        if req.url.startswith(('file:', 'blob:', 'data:')):
            return route.continue_()
        if (req.method == 'GET' and req.url.startswith(origin + '/') and
                not urlsplit(req.url).query and req.resource_type in
                ('document', 'script', 'font', 'stylesheet', 'image')):
            return route.continue_()
        problems.append(req.url)
        route.abort()

    context.route('**/*', restrict)
    context.on('page', lambda p: p.on('pageerror', lambda e: problems.append(str(e))))
    context.add_init_script("""(() => {
        const makeURL = URL.createObjectURL.bind(URL);
        window.wavDigests = [];
        URL.createObjectURL = value => {
            if (value.type === 'audio/wav' && location.protocol === 'http:') {
                wavDigests.push(value.arrayBuffer().then(bytes => crypto.subtle.digest('SHA-256', bytes))
                    .then(hash => Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')));
            }
            return makeURL(value);
        };
    })();""")
    page = context.new_page()
    scenario = page.locator('#output [role=status]')
    send = example(page, origin)

    def offer():
        with page.expect_popup() as popup:
            send.click()
        studio = popup.value
        expect(button(studio, 'Use edited WAV')).to_be_visible()
        expect(send).to_be_disabled()
        assert studio.url == origin + '/creators/index.html#audio-to-video'
        assert studio.evaluate('window.opener === null && wavDigests.length === 0')
        assert studio.evaluate('document.documentElement.scrollWidth') <= 390
        expect(studio.locator('#tool audio')).to_be_hidden()
        return studio

    with page.expect_download() as download:
        button(page, 'Save WAV').click()
    digest = sha256(download.value.path().read_bytes()).hexdigest()
    # An unrelated same-origin message cannot claim the one-use port.
    page.evaluate('''() => {
        const openTab = window.open.bind(window);
        window.open = (...args) => {
            window.open = openTab;
            const thief = new MessageChannel();
            window.stray = false;
            thief.port1.onmessage = () => { window.stray = true; };
            window.postMessage('darby-wav/1', location.origin, [thief.port2]);
            return openTab(...args);
        };
    }''')
    studio = offer()
    assert not page.evaluate('window.stray')
    button(studio, 'Use edited WAV').evaluate('el => el.click()')
    expect(button(studio, 'Use edited WAV')).to_be_enabled()
    assert studio.evaluate('wavDigests.length') == 0
    button(studio, 'Use edited WAV').press('Enter')
    source = studio.locator('#tool audio')
    expect(source).to_be_visible()
    assert source.evaluate('a => a.paused && a.duration === 12')
    assert studio.evaluate('Promise.all(wavDigests)') == [digest]
    assert studio.evaluate('localStorage.length + sessionStorage.length') == 0
    expect(studio.get_by_text('edited-recording.wav', exact=False)).to_be_visible()
    expect(button(studio, 'Use edited WAV')).to_have_count(0)
    expect(send).to_be_enabled()
    button(studio, 'Render my video').click()
    expect(studio.locator('#tool [role=status]')).to_contain_text('permission')
    studio.get_by_label('I have permission', exact=False).check()
    studio.get_by_label('Clip end in seconds').fill('1.5')
    button(studio, 'Render my video').click()
    video = studio.locator('#tool video')
    expect(video).to_be_visible(timeout=18000)
    with studio.expect_download() as download:
        studio.get_by_role('button', name='Save my video', exact=False).click()
    assert download.value.path().stat().st_size > 1024
    studio.reload()
    studio.get_by_label('Video title', exact=True).wait_for()
    expect(source).to_be_hidden()
    assert studio.evaluate('wavDigests.length') == 0
    studio.close()

    # Either side can cancel. A changed source must invalidate the outstanding offer.
    studio = offer()
    button(studio, 'Skip transfer').click()
    expect(scenario).to_contain_text('cancelled')
    assert studio.evaluate('wavDigests.length') == 0
    studio.close()
    studio = offer()
    button(page, 'Cancel transfer').click()
    expect(button(studio, 'Use edited WAV')).to_have_count(0)
    assert studio.evaluate('wavDigests.length') == 0
    studio.close()
    studio = offer()
    page.select_option('#level-preset', 'music')
    expect(button(studio, 'Use edited WAV')).to_have_count(0)
    expect(send).to_have_count(0)
    assert studio.evaluate('wavDigests.length') == 0
    studio.close()
    button(page, 'Level my audio').click()
    studio = offer()
    studio.evaluate('Date.now = () => Number.MAX_SAFE_INTEGER')
    button(studio, 'Use edited WAV').click()
    expect(send).to_be_enabled()
    assert studio.evaluate('wavDigests.length') == 0
    studio.close()

    # A local file selection or synthetic test must beat a pending edit.
    studio = offer()
    studio.locator('#tool summary').first.click()
    button(studio, 'Try a three-second test tone').click()
    expect(button(studio, 'Use edited WAV')).to_have_count(0)
    expect(studio.locator('#tool audio')).to_be_visible()
    assert studio.locator('#tool audio').evaluate('a => a.duration === 3')
    expect(send).to_be_enabled()
    studio.close()

    send = example(page, origin, 'show-on-autopilot', None)
    studio = offer()
    button(studio, 'Use edited WAV').click()
    expect(studio.locator('#tool audio')).to_be_visible()
    assert studio.locator('#tool audio').evaluate('a => a.paused && a.duration < 10 && a.duration > 8')
    studio.close()

    # A blocked popup or file origin always leaves the original Save WAV route.
    page.evaluate('window.open = () => null')
    send.click()
    expect(scenario).to_contain_text('Save WAV')
    expect(send).to_be_enabled()
    expect(button(page, 'Save WAV')).to_be_enabled()
    direct = example(page, ROOT.as_uri())
    expect(direct).to_have_count(0)
    expect(page.locator('#output')).to_contain_text('Choose Save WAV')
    expect(button(page, 'Save WAV')).to_be_enabled()
    browser.close()
    server.shutdown()
    assert not problems, problems
    print('Passed WAV identity, video export, consent, source isolation, expiry, cleanup, two editors and offline fallback.')
