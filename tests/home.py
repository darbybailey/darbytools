"""Offline browser checks for the five household tools, including project round-trips."""
import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

if not __debug__:
    raise SystemExit("Enable Python assertions before running this test.")

start = (Path(__file__).resolve().parents[1] / 'public' / 'workshop.html').as_uri()
errors = []


def local_only(route):
    if route.request.url.startswith(('file:', 'data:', 'blob:')):
        return route.continue_()
    errors.append('Unexpected request outside the local app')
    route.abort()


def tool(slug, title):
    page.goto(start + '#' + slug)
    expect(page.locator('h1')).to_have_text(title)
    click('Try example')


def click(label):
    page.get_by_role('button', name=label, exact=True).click()


def draft():
    return page.get_by_label('Editable result').input_value()


def snapshot():
    if not page.locator('#save-project').is_visible():
        page.locator('#project summary').click()
    with page.expect_download() as event:
        page.click('#save-project')
    return json.loads(Path(event.value.path()).read_text())


def load(project, message='Project opened'):
    page.set_input_files('#open-project', {
        'name': 'example.darby.json', 'mimeType': 'application/json', 'buffer': json.dumps(project).encode()
    })
    expect(page.locator('#project-status')).to_contain_text(message)


def roundtrip(slug):
    for width in (320, 390, 1280):
        page.set_viewport_size({'width': width, 'height': 860})
        assert page.evaluate('document.documentElement.scrollWidth') <= width, (slug, width)
    saved = snapshot()
    assert saved['tool'] == slug
    page.reload()
    page.locator('#project summary').click()
    load(saved)
    assert snapshot() == saved, slug
    print('Layout and project round-trip passed for', slug)
    return saved


def recipe():
    tool('recipe-card-reader', 'Recipe Card Reader')
    click('Scale recipe')
    assert '3 cups oats' in draft() and '2 1/4 cups milk' in draft()
    assert '1/2 cup raisins' in draft() and '3/4 tsp cinnamon' in draft()
    assert 'Apple slices to taste' in draft()
    expect(page.get_by_role('button', name='Read step aloud')).to_be_disabled()
    page.evaluate('window.enableLocal()')
    click('Read step aloud')
    assert page.evaluate('window.spoken') == [['Stir the oats, milk, raisins and cinnamon together.', True]]
    click('Next step')
    assert page.evaluate('window.cancelled') == 1
    expect(page.locator('#workspace')).to_contain_text('2 of 3')
    page.fill('#ingredients', '1/0 cup milk')
    click('Scale recipe')
    assert page.locator('#output textarea').count() == 0
    expect(page.locator('#workspace .bad')).to_contain_text('ingredient 1')
    page.fill('#ingredients', '2 1/2 cups rice\n⅔ cup water\n1 1/8 tsp salt\n.5 tsp lemon')
    click('Scale recipe')
    for qty in ['3 3/4 cups rice', '1 cup water', '1 11/16 tsp salt', '3/4 tsp lemon']:
        assert qty in draft(), qty
    roundtrip('recipe-card-reader')


def garden():
    tool('garden-notes', 'Garden Notes')
    page.fill('#observed', '2024-02-28')
    page.fill('#revisit', '1')
    click('Add observation')
    expect(page.locator('article')).to_contain_text('2024-02-29')
    click('Mark checked')
    click('New observation')
    page.fill('#observed', '2024-03-09')
    page.fill('#revisit', '2')
    page.fill('#observation', 'Leaves <b>two</b>')
    click('Add observation')
    assert page.locator('article').count() == 2 and page.locator('article b').count() == 0
    click('Make garden report')
    assert '2024-03-11' in draft() and 'Checked · 2024-02-29' in draft()
    saved = roundtrip('garden-notes')
    saved['fields']['garden-log'] = '[["2024-02-30","Test","Note","",false]]'
    load(saved, 'could not be restored')
    assert page.locator('article').count() == 2


def outdoors():
    tool('outside-minutes', 'Outside Minutes')
    page.fill('#outing-day', '2024-03-10')
    click('Log minutes')
    expect(page.locator('.metric')).to_contain_text('25 min · 2024-03-04 to 2024-03-10')
    page.fill('#outing-minutes', '1440')
    click('Log minutes')
    expect(page.locator('.bad')).to_contain_text('1,440')
    page.fill('#outing-minutes', '5')
    click('Log minutes')
    expect(page.locator('.metric')).to_contain_text('30 min')
    click('Next week')
    expect(page.locator('.metric')).to_contain_text('0 min · 2024-03-11')
    click('Previous week')
    click('Make weekly summary')
    assert 'Sun 2024-03-10 · 30 min' in draft() and 'A walk after lunch' in draft()
    roundtrip('outside-minutes')


def bedtime():
    tool('bedtime-list', 'Bedtime List')
    click('Add tasks')
    page.get_by_role('button', name='Move to top').last.click()
    page.get_by_role('checkbox', name='Pack lunch').click()
    click('Make printable list')
    assert draft().index('Water the window box') < draft().index('Take books')
    assert '[x] Pack lunch' in draft()
    roundtrip('bedtime-list')
    expect(page.get_by_role('checkbox', name='Pack lunch')).to_be_checked()
    page.once('dialog', lambda d: d.accept())
    click('Clear list')
    assert not page.locator('#workspace input[type=checkbox]').count()


def routine():
    tool('routine-builder', 'Routine Builder')
    click('Build routine')
    assert '10:00 (minutes:seconds)' in draft()
    click('Start')
    click('Pause')
    click('Skip step')
    expect(page.locator('#workspace')).to_contain_text('Step 2 of 4')
    click('Reset timer')
    page.fill('#sequence', '0:60 Check duration')
    click('Build routine')
    expect(page.locator('.bad')).to_contain_text('Check step 1')
    page.fill('#sequence', '0:01 Finish')
    click('Build routine')
    click('Start')
    expect(page.get_by_role('button', name='Start again', exact=True)).to_be_visible()
    roundtrip('routine-builder')


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
    page = browser.new_page(timezone_id='America/New_York')
    page.set_default_timeout(6500)
    page.route('**/*', local_only)
    page.on('pageerror', lambda e: errors.append(str(e)))
    # The first available voice is remote. It must never be chosen.
    page.add_init_script("""(() => {
      window.spoken = []; window.cancelled = 0;
      const synth = new EventTarget();
      let voices = [{name:'Remote', lang:'en-US', localService:false}];
      synth.getVoices = () => voices;
      synth.speak = u => window.spoken.push([u.text, u.voice.localService]);
      synth.cancel = () => window.cancelled++;
      window.enableLocal = () => {
        voices.push({name:'Device', lang:'en-US', localService:true});
        synth.dispatchEvent(new Event('voiceschanged'));
      };
      Object.defineProperty(window,'speechSynthesis',{value:synth});
      Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class {
        constructor(text){this.text=text;}
      }});
    })();""")
    for check in (recipe, garden, outdoors, bedtime, routine):
        check()
    browser.close()
    assert not errors, errors
    print('All five home tools passed without external requests.')
