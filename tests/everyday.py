"""Run synthetic browser checks against the seven-tool static pilot.

Python 3.10+, Playwright and Chromium are required.
Example: CHROMIUM=/path/to/chromium python3 tests/everyday.py public/everyday --output checked.json
Omit CHROMIUM to use Playwright's installed Chromium.
Only /tools/ and its script/style files are served, on IPv4 loopback.
"""
import argparse
import array
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import math
import os
from pathlib import Path
import re
import sys
import threading
import traceback
from urllib.parse import unquote, urlparse
import wave

from playwright.sync_api import sync_playwright


args = argparse.ArgumentParser(description=__doc__)
args.add_argument("tools", type=Path, help="directory containing the pilot's index.html")
args.add_argument("--output", type=Path, help="optional JSON results")
args.add_argument("--width", type=int, default=1300)
options = args.parse_args()
root_dir = options.tools.resolve()
if not (root_dir / "index.html").is_file():
    raise SystemExit("Missing tools/index.html")
if not __debug__:
    raise SystemExit("Run without Python optimization so assertions remain enabled.")


class StaticPilot(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(root_dir), **kw)

    def do_GET(self):
        path = unquote(urlparse(self.path).path)
        if not re.fullmatch(r'/tools/(?:index\.html|style\.css|(?:shared|modules)/[\w-]+\.js)?', path):
            return self.send_error(403)
        self.path = path.removeprefix("/tools") or "/"
        if not (root_dir / self.path[1:]).resolve().is_relative_to(root_dir):
            return self.send_error(403)
        return super().do_GET()

    def do_HEAD(self):
        self.send_error(405)

    def log_message(self, *a):
        pass


records, problems = [], []
ids = {49: 'this-weeks-food', 51: 'phone-call-helper', 61: 'bulletin-maker',
       62: 'volunteer-schedule', 73: 'ask-my-files', 2: 'trim-silence',
       81: 'resume-helper'}


def restrict(route):
    u = route.request.url
    if u.startswith(url) and route.request.method == "GET":
        route.continue_()
    elif u.startswith(("blob:", "data:")):
        route.continue_()
    else:
        problems.append("Unexpected external request or method")
        route.abort()


def record(i, check, limit='', result='Passed'):
    print(f'{i:3}  {result:<6}  {check}')
    records.append(dict(id=i, check=check, result=result, limit=limit))


def open_tool(i):
    if page.locator('#home').is_hidden():
        page.locator('a.back').click()
    page.locator('#home').wait_for()
    page.locator(f'#cards a[href="#{ids[i]}"]').first.click()
    page.locator('#root > *').first.wait_for()
    assert page.url.endswith('#' + ids[i])


def btn(text):
    page.get_by_role('button', name=text, exact=True).click()


def fill(field, value):
    page.locator('#f-' + field).fill(value)


def cell(field, row, column, value):
    page.locator(f'[id^="f-{field}-{row}-{column}-"]').fill(value)


def body():
    return page.locator('#root').inner_text()


def paper():
    return page.locator('#result textarea').input_value()


def downloaded_text():
    with page.expect_download() as dl:
        page.locator('#result').get_by_role("button", name=re.compile("Save|Download", re.I)).first.click()
    return Path(dl.value.path()).read_text()


def synthetic_upload(field, length, name):
    # A local in-memory file to test size checks without a large transfer.
    field.evaluate('''(el, [length, name]) => {
        const d = new DataTransfer();
        d.items.add(new File([new Uint8Array(length)], name));
        el.files = d.files;
        el.dispatchEvent(new Event('change', {bubbles:true}));
    }''', [length, name])


def minutes(n, total):
    page.locator('#minutes').fill(str(n))
    page.locator('#record').click()
    meter = page.locator('#meter').inner_text()
    assert re.search(rf'\b{total}\b', meter), meter


def food():
    open_tool(49)
    names = ['Rice', 'Soup', 'Tacos', 'Stew', 'Pasta', 'Wrap']
    ingredients = ['Garlic, Rice', 'Onions, garlic', 'Salsa', 'Peas', 'Tomato', 'Beans']
    btn('Add a meal')
    for k, name in enumerate(names):
        cell('meals', k, 0, name)
        cell('meals', k, 1, ingredients[k])
    btn('Plan this week')
    result = paper()
    assert 'Monday: Rice' in result and 'Friday: Pasta' in result
    assert 'Garlic (for 2 meals)' in result and 'Beans' not in result
    record(49, 'Built five dinners and combined repeated ingredients.', 'Counts meal mentions only.')
    page.locator('#result').get_by_role('button', name=re.compile('^Keep')).first.click()
    minutes(5, 5)
    minutes(7, 7)
    open_tool(49)
    assert page.locator('[id^="f-meals-5-0-"]').input_value() == 'Wrap'
    assert page.locator('[id^="f-meals-5-1-"]').input_value() == 'Beans'
    btn('Plan this week')
    assert 'Monday: Wrap' in paper()
    record(49, 'Restored all six meal rows and rotated the starting dinner after reopening the tool.', 'The pilot saves values for this tab only.')


def phone():
    open_tool(51)
    btn('Write my script')
    assert not page.locator('#result').count()
    fill('who', 'Sample art studio')
    fill('want', 'Move my appointment to Friday')
    fill('name', 'Example')
    fill('have', 'Blue sketchbook\nPencil')
    btn('Write my script')
    script = paper()
    assert 'Sample art studio' in script and '[ ] Blue sketchbook' in script
    assert 'move my appointment to Friday' in script
    assert downloaded_text() == script
    record(51, 'Required fields blocked an empty script. Script and checklist matched downloaded text.', 'Synthetic input. No call placed.')
    minutes(11, 18)
    record(23, 'Editing the meal estimate from 5 to 7 and adding 11 for the script produced 18 minutes.', 'User-entered estimates only.')


def bulletin():
    open_tool(61)
    fill('group', 'Sample Club')
    fill('date', '2026-12-17')
    cell('items', 0, 0, 'Art session')
    cell('items', 0, 1, 'Thursday noon')
    cell('items', 1, 0, 'Coffee talk')
    btn('Make the bulletin')
    first = paper()
    assert 'SAMPLE CLUB' in first and 'Art session' in first and 'Coffee talk' in first
    assert downloaded_text() == first
    page.locator('#result textarea').fill(first + '\nPrint edit')
    btn('Show the read-aloud version')
    spoken = paper()
    assert 'Good morning' in spoken and 'Art session' in spoken and 'Coffee talk' in spoken
    record(61, 'Prepared print and spoken scripts from two announcements and matched the exported text.', 'Actual print and speech playback untested.')
    page.locator('#result textarea').fill(spoken + '\nSpoken edit')
    btn('Show the printed version')
    assert paper() == first + '\nPrint edit'
    btn('Show the read-aloud version')
    assert paper() == spoken + '\nSpoken edit'
    record(61, 'Retained each edited version across repeated format switches.')


def volunteers():
    open_tool(62)
    fill('role', 'Readers')
    fill('names', 'Alpha\nBeta\nDelta\nGamma')
    fill('per', '2')
    fill('times', '4')
    fill('start', '2026-12-17')
    btn('Make the schedule')
    s = paper()
    lines = s.split("EACH PERSON")[0].splitlines()
    assert all(sum(n in x for x in lines) == 2 for n in ['Alpha', 'Beta', 'Delta', 'Gamma'])
    assert s.count('Hi ') == 4 and downloaded_text() == s
    assert '2026' in ''.join(lines) and '2027' in ''.join(lines)
    fill('per', '5')
    btn('Make the schedule')
    assert 'short-handed' in paper()
    record(62, 'Four volunteers took two shifts each. Export matched. A five-person request showed a shortfall.', 'No messages sent.')
    fill('names', 'Alpha\nAlpha\nGamma')
    fill('per', '2')
    btn('Make the schedule')
    assert re.search('Duplicate names found', body(), re.I)
    if page.locator('#result textarea').is_visible():
        assert 'Alpha and Alpha' not in paper() and paper().count('Hi Alpha') <= 1
    record(62, 'Blocked duplicate names before generating overlapping assignments.')


def files():
    open_tool(73)
    page.locator('#files').set_input_files([
        dict(name='alpha.txt', mimeType='text/plain', buffer=b'A filter is beside the red door.'),
        dict(name='beta.md', mimeType='text/markdown', buffer=b'A filter is by the blue gate.'),
        dict(name='gamma.csv', mimeType='text/csv', buffer=b'id,name\n1,Watermelon'),
        dict(name='scan.pdf', mimeType='application/pdf', buffer=b'%PDF-1.6\n\0\1\2\3')])
    page.get_by_text('3 files', exact=False).first.wait_for()
    assert 'not plain text' in body()
    synthetic_upload(page.locator('#files'), 25*1024*1024, 'full.txt')
    page.locator('#root .status').filter(has_text='exceed the total 25 MiB').first.wait_for()
    q = page.locator('#q')
    q.fill('filter -blue')
    btn('Find it')
    assert 'From alpha.txt' in body() and 'From beta.md' not in body()
    q.fill('gate OR watermelon')
    btn('Find it')
    assert 'From beta.md' in body() and 'From gamma.csv' in body() and 'From alpha.txt' not in body()
    btn('Take these files away')
    assert 'No files are open now.' in body()
    assert 'From beta.md' not in page.locator('#root').text_content() and q.input_value() == ''
    record(73, 'TXT, Markdown and CSV returned expected OR and exclusion hits. PDF and excess input rejected. Clearing removed results and query.', 'Small content fixtures plus aggregate cap. No large corpus benchmark.')


def trim():
    open_tool(2)
    file_ctl = page.locator('#recording')
    rate = 48000

    def make_wav(samples, channels=1, hz=rate):
        buf = io.BytesIO()
        with wave.open(buf, 'wb') as audio:
            audio.setnchannels(channels)
            audio.setsampwidth(2)
            audio.setframerate(hz)
            if sys.byteorder != 'little':
                samples.byteswap()
            audio.writeframes(samples.tobytes())
        return buf.getvalue()

    def upload(data):
        file_ctl.set_input_files(dict(name='test.wav', mimeType='audio/wav', buffer=data))

    def rejected(message):
        btn('Trim the silence')
        page.locator('#root .status').filter(has_text=message).first.wait_for()
        assert file_ctl.is_enabled()
        assert not page.locator('#result').count()

    def download(n):
        btn('Trim the silence')
        player = page.locator('#result audio')
        player.wait_for()
        player.evaluate('''(audio) => {
            if(audio.readyState >= 1) return true;
            return new Promise((resolve, reject) => {
                const fail = setTimeout(()=>reject(Error('Missing audio metadata')), 6000);
                audio.addEventListener('loadedmetadata', () => {clearTimeout(fail);resolve(true)}, {once:true});
            });
        }''')
        with page.expect_download() as dl:
            page.locator('#result a[download]').click()
        with wave.open(str(dl.value.path()), 'rb') as audio:
            seconds = audio.getnframes() / audio.getframerate()
            yy = array.array('h', audio.readframes(audio.getnframes()))
            if sys.byteorder != 'little':
                yy.byteswap()
            assert audio.getnchannels() == n and audio.getsampwidth() == 2
            assert audio.getframerate() == 44100
            assert abs(seconds - player.evaluate('(e) => e.duration')) < 0.01
            return seconds, yy

    def crossings(x):
        return sum(a <= 300 < b for a, b in zip(x, x[1:]))

    def tone(hz, i):
        return int(3000 * math.sin(2 * math.pi * hz * i / rate))

    rejected('Choose a short recording')
    synthetic_upload(file_ctl, 16*1024*1024 + 1, 'oversize.wav')
    rejected('16 MiB')
    upload(b'not a WAV file')
    rejected('could not be decoded')
    upload(make_wav(array.array('h', [0]) * (301 * 8000), hz=8000))
    rejected('five minutes')
    mono = array.array('h', (tone(220 if i < 4*rate else 440, i)
        if (rate <= i < 3*rate or 5*rate <= i < 7*rate) else 0 for i in range(8*rate)))
    upload(make_wav(mono))
    fill('keep', '2')
    rejected('Keep less')
    fill('keep', '0.6')
    seconds, yy = download(1)
    first, second = crossings(yy[:len(yy)//2]), crossings(yy[len(yy)//2:])
    assert 4 <= seconds <= 6 and 435 <= first <= 445 and 875 <= second <= 885
    record(2, f'An 8-second 48 kHz mono input yielded a {seconds:.3f}-second 44.1 kHz WAV with both tones in order ({first} and {second} threshold crossings).', 'Synthetic tones only. Quiet speech and other codecs untested.')
    record(2, 'Rejected a missing recording, oversized or malformed WAV, 301-second WAV and inconsistent pause settings. A valid upload then worked.', 'No memory stress test.')

    stereo = array.array('h', (x for i in range(6*rate) for x in
        (tone(330, i) if rate <= i < 2*rate else 0, tone(550, i) if 4*rate <= i < 5*rate else 0)))
    upload(make_wav(stereo, 2))
    seconds, yy = download(2)
    left, right = yy[0::2], yy[1::2]
    split = len(left)//2
    assert 2.9 < seconds < 3.3 and 326 <= crossings(left) <= 334 and 546 <= crossings(right) <= 554
    assert crossings(left[split:]) == 0 and crossings(right[:split]) == 0
    record(2, 'A stereo WAV retained the left and right tone bursts on their original channels. Checked the duration of preview and downloaded WAV.', 'Browser audio metadata only. No listening test.')

    upload(make_wav(array.array('h', (tone(330, i) for i in range(2*rate)))))
    seconds, yy = download(1)
    assert abs(seconds - 2) < .01 and 655 <= crossings(yy) <= 665, (seconds, crossings(yy))
    record(2, 'A continuous 2-second tone without pauses remained intact.', 'One synthetic signal level.')


def resume():
    open_tool(81)
    assert page.locator('#resume-file').count()
    assert page.locator('#resume').count()
    assert page.locator('#job').count()
    assert 'Coming soon' in body()
    btn('Prepare my resume')
    assert not page.locator('#resume-output').input_value()
    assert 'Paste a resume' in body()
    page.locator('#resume').fill('Jordan Hale\nSupport specialist')
    btn('Prepare my resume')
    assert 'Paste the job description' in body()
    page.locator('#job').fill('Need a support specialist who writes clearly.')
    btn('Prepare my resume')
    assert 'coming soon' in page.locator('#resume-output').input_value().lower()
    record(81, 'Opened Resume Helper, required a resume and a job description, and showed the coming-soon output.', 'No AI rewrite. Plain-text inputs only.')


def clear_session():
    assert re.search(r'\b18\b', page.locator('#meter').inner_text())
    page.locator('#erase').click()
    assert re.search(r'\b0\b', page.locator('#meter').inner_text())
    open_tool(49)
    assert page.locator('[id^="f-meals-0-0-"]').input_value() == ''
    assert page.evaluate('!localStorage.length && !sessionStorage.length')
    page.reload()
    assert re.search(r'\b0\b', page.locator('#meter').inner_text())
    record(25, 'The counter and saved meal inputs cleared. Browser local and session storage stayed empty.', 'One browser tab. No cross-device persistence.')


with ThreadingHTTPServer(('127.0.0.1', 0), StaticPilot) as server:
    url = f'http://127.0.0.1:{server.server_port}/tools/'
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None,
            args=['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1'])
        context = browser.new_context(viewport={'width': options.width, 'height': 850},
            service_workers='block', accept_downloads=True, reduced_motion='reduce', locale='en-US')
        context.route('**/*', restrict)
        page = context.new_page()
        page.set_default_timeout(4500)
        page.on('pageerror', lambda e: problems.append(str(e)))
        page.on('console', lambda m: problems.append(m.text[:160]) if m.type == 'error' else None)
        page.on('dialog', lambda d: d.accept())
        page.goto(url)
        for i, run in [(49, food), (51, phone), (61, bulletin), (62, volunteers),
                       (73, files), (2, trim), (81, resume), (25, clear_session)]:
            try:
                run()
                assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
            except Exception as exc:
                traceback.print_exc()
                record(i, run.__name__ + ' regression check', type(exc).__name__, 'Failed')
        browser.close()
    server.shutdown()
if problems:
    print(problems)
if options.output:
    options.output.write_text(json.dumps(records, ensure_ascii=False, indent=2) + '\n')
if problems or any(r['result'] != 'Passed' for r in records):
    raise SystemExit(1)
print('All checks passed. No uncaught page errors, console errors or requests to external services.')
