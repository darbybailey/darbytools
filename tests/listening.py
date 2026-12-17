"""Local voice practice. Mock the operating system voice list, completion and clock."""
import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

start = (Path(__file__).resolve().parents[1] / 'public' / 'workshop.html').as_uri()
errors = []


def do(name):
    page.get_by_role('button', name=name, exact=True).click()


def workspace(text):
    expect(page.locator('#workspace')).to_contain_text(text)


def widths():
    for w in (320, 390, 1280):
        page.set_viewport_size({'width': w, 'height': 900})
        assert page.evaluate('document.documentElement.scrollWidth') <= w


def roundtrip():
    page.locator('#project summary').click()
    with page.expect_download() as ev:
        page.click('#save-project')
    raw = Path(ev.value.path()).read_bytes()
    page.reload()
    page.locator('#project summary').click()
    page.set_input_files('#open-project', {'name': 'draft.json', 'mimeType': 'application/json', 'buffer': raw})
    expect(page.locator('#project-status')).to_contain_text('Project opened')
    assert page.evaluate('utterances.length') == 0
    return json.loads(raw)


def manuscript():
    page.goto(start + '#book-to-audiobook')
    do('Try example')
    do('Prepare book')
    do('Read from here')
    workspace('Choose an available local device voice')
    assert page.evaluate('utterances.length') == 0
    page.evaluate('setLocal(true)')
    assert page.locator('#device-voice option').count() == 1
    page.select_option('#reading-rate', '1.75')
    do('Read from here')
    assert page.evaluate('utterances[0].rate') == 1.75
    assert page.evaluate('utterances[0].voice.localService')
    page.evaluate("utterances[0].onend({type:'end'})")
    assert page.evaluate('utterances.length') == 2
    do('Pause')
    page.evaluate("utterances[1].onend({type:'end'})")
    assert page.evaluate('utterances.length') == 2
    assert page.evaluate('stops') == 1
    text = '# First\r\nA new page.\n## Second\n' + ('Big words. ' * 75) + '\nLast line.'
    page.set_input_files('#manuscript-file', {'name': 'sample.md', 'mimeType': 'text/markdown', 'buffer': text.encode()})
    expect(page.locator('#chapter option')).to_have_count(2)
    page.select_option('#chapter', '1')
    expect(page.locator('#workspace .reader')).to_have_text('Second')
    do('Next passage')
    seen = page.locator('.reader').inner_text()
    assert len(seen) <= 200 and seen.startswith('Big words.')
    widths()
    saved = roundtrip()
    assert saved['fields']['bookmark'] == '3'
    assert page.locator('.reader').inner_text() == seen
    page.set_input_files('#manuscript-file', {'name': 'test.txt', 'mimeType': 'text/plain', 'buffer': b'\xff'})
    workspace('Choose a UTF-8 text file')
    assert page.locator('.reader').inner_text() == seen
    page.set_input_files('#manuscript-file', {'name': 'book.txt', 'mimeType': 'text/plain', 'buffer': b'Chapter 1\nTiny.'})
    expect(page.locator('#workspace .reader')).to_have_text('Chapter 1')
    page.evaluate('setLocal(true)')
    do('Read from here')
    page.evaluate('setLocal(false); utterances[0].onend({type:"end"})')
    workspace('Choose an available local device voice')
    assert page.evaluate('utterances.length') == 1
    print('Book passed TXT and MD import, chapter navigation, bookmark restore, pause and local voice removal.')


def bedtime():
    page.goto(start + '#bedtime-story')
    do('Try example')
    do('Prepare story')
    workspace('little bakery')
    do('A Blanket for the Hill')
    do('Prepare story')
    workspace('hill behind the house')
    do('The Last Stop')
    do('Prepare story')
    workspace('little green train')
    page.fill('#manuscript', 'A small light.\nGoodnight.')
    do('Prepare story')
    page.select_option('#sleep', '5')
    page.evaluate('setLocal(true)')
    do('Read from here')
    page.clock.fast_forward(300100)
    workspace('Sleep timer finished')
    assert page.evaluate('stops') == 1
    page.evaluate('utterances[0].onend({type:"end"})')
    assert page.evaluate('utterances.length') == 1
    do('Read from here')
    page.evaluate('utterances[1].onend({type:"end"}); utterances[2].onend({type:"end"})')
    workspace('Reading complete')
    assert page.evaluate('utterances.length') == 3
    widths()
    roundtrip()
    workspace('Goodnight.')
    print('Bedtime Story passed all originals, own text, sleep cutoff, stale playback and completion.')


def move():
    page.goto(start + '#move')
    do('Try example')
    page.check('#spoken')
    do('Start break')
    workspace('The timer will continue')
    page.evaluate('setLocal(true)')
    page.clock.fast_forward(61000)
    workspace('Cue 2 of 5')
    assert page.evaluate('utterances.length') == 1
    do('Pause')
    label = page.locator('.metric').inner_text()
    page.clock.fast_forward(180000)
    assert label == page.locator('.metric').inner_text()
    do('Resume')
    page.evaluate('hidePage()')
    workspace('Paused.')
    page.evaluate('showPage()')
    do('Resume')
    page.clock.fast_forward(300000)
    workspace('Break complete')
    page.select_option('#break-length', '15')
    page.fill('#cues', 'Rest\nTake a quiet moment.')
    do('Start break')
    workspace('Cue 1 of 2')
    page.clock.fast_forward(451000)
    workspace('Cue 2 of 2')
    do('Reset')
    workspace('15:00')
    page.select_option('#break-length', '10')
    workspace('10:00')
    widths()
    roundtrip()
    workspace('Ready when you are.')
    page.evaluate('setLocal(true)')
    do('Start break')
    page.evaluate("window.dispatchEvent(new Event('pagehide'))")
    assert page.evaluate('stops') == 1
    page.clock.fast_forward(700000)
    assert page.evaluate('utterances.length') == 1
    print('Move passed all durations, silent fallback, custom cues, timer pause and hidden tab cleanup.')


def local_only(route):
    if route.request.url.startswith(('file:', 'data:', 'blob:')):
        return route.continue_()
    errors.append('Unexpected external request')
    route.abort()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
    page = browser.new_page()
    page.set_default_timeout(8000)
    page.route('**/*', local_only)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.clock.install()
    page.add_init_script("""(() => {
      const service = new EventTarget();
      const remote = {name:'Online',lang:'en-US',voiceURI:'remote',localService:false};
      const local = {name:'Device',lang:'en-US',voiceURI:'local',localService:true};
      let list = [remote];
      window.utterances = []; window.stops = 0;
      window.setLocal = yes => {
        list = yes ? [remote, local] : [remote];
        service.dispatchEvent(new Event('voiceschanged'));
      };
      service.getVoices = () => list;
      service.speak = u => window.utterances.push(u);
      service.cancel = () => window.stops++;
      Object.defineProperty(window, 'speechSynthesis', {value:service});
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {value: class {
        constructor(text){this.text=text;}
      }});
      function visibility(hidden) {
        Object.defineProperty(document, 'hidden', {value:hidden, configurable:true});
        document.dispatchEvent(new Event('visibilitychange'));
      }
      window.hidePage = () => visibility(true);
      window.showPage = () => visibility(false);
    })()""")
    manuscript()
    bedtime()
    move()
    browser.close()
    assert not errors, errors
