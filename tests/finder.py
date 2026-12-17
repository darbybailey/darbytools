"""Local Chromium checks for task search. Run with python3 tests/finder.py."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1] / 'public'
CATALOG = json.loads((ROOT / 'tools.json').read_text())['tools']


class Static(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *_):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), Static) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    site = f'http://127.0.0.1:{server.server_port}/'
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
    problems = []

    def block_other_requests(route):
        if route.request.method == 'GET' and route.request.url in {site, site+'style.css', site+'catalog.js'}:
            return route.continue_()
        problems.append(route.request.url)
        route.abort()

    static = browser.new_page(java_script_enabled=False)
    static.route('**/*', block_other_requests)
    static.goto(site)
    assert static.locator('.finder').is_hidden()
    assert static.locator('.card:visible').count() == len(CATALOG)
    static.close()

    page = browser.new_page()
    page.set_default_timeout(4000)
    page.on('pageerror', lambda error: problems.append(str(error)))
    page.route('**/*', block_other_requests)
    page.goto(site)
    search = page.get_by_role('searchbox', name='Find a tool')
    cards = page.locator('.card:visible')

    def look_up(phrase):
        search.fill(phrase)
        return cards.locator('h2').all_text_contents()

    for tool in CATALOG:
        assert look_up(tool['name']) == [tool['name']], tool['name']
        assert cards.get_attribute('href') == tool['href']
        assert 'Enter to open' in page.inner_text('#count')
    # Every adjacent, unequal letter swap within a word of every title.
    # A typo must include the intended tool without opening it automatically.
    swaps = page.evaluate("""() => {
        let tested = 0;
        for (const card of cards) {
            const name = card.name;
            for (let i = 0; i + 1 < name.length; i++) {
                if (!/[a-z][a-z]/.test(name.slice(i,i+2)) || name[i] === name[i+1]) continue;
                const typo = name.slice(0,i)+name[i+1]+name[i]+name.slice(i+2);
                const {results, suggested} = search(typo);
                if (!results.includes(card) || (!suggested && results.length === 1))
                    throw Error('Unsafe or missing suggestion for '+typo);
                tested++;
            }
        }
        return tested;
    }""")
    assert look_up('CSV') == ['Ask My Files', 'What Changed?']
    assert look_up('remove pauses') == ['Trim the Silence']
    assert 'Enter to open' in page.inner_text('#count')

    cases = {
        'remove background hum': 'Noise Cleaner',
        'turn a voice recording into a video': 'Audio to Video',
        'check what my agent can do': 'Kokeshi',
        'I need to find duplicate files': 'Memory Keeper',
        'how do I animate my GPS route?': 'Flyover Video',
        'I want to draw a family tree': 'Fan Chart',
        'help me make flash cards': 'Study Cards',
        'compare two spreadsheets': 'What Changed?',
        'audio ot video': 'Audio to Video',
        'audio to vidoe': 'Audio to Video',
        'kokesihi': 'Kokeshi',
        'noise clener': 'Noise Cleaner',
        'captioxs': 'Captions',
    }
    for phrase, name in cases.items():
        assert look_up(phrase) == [name], phrase
        assert '1 suggestion' in page.inner_text('#count')
        search.press('Enter')
        expect(cards).to_be_focused()
        assert page.url == site
        cards.press('Escape')
        expect(search).to_be_focused()
        assert search.input_value() == '' and cards.count() == len(CATALOG)
    for phrase in ['no match possible', 'kokeshiXYZ', 'find duplicate files unrelated', '<img src="invalid">']:
        assert not look_up(phrase), phrase
        assert page.locator('.empty').is_visible()
    search.press('Enter')
    expect(page.locator('#clear')).to_be_focused()
    page.click('#clear')
    assert page.evaluate('localStorage.length + sessionStorage.length') == 0

    phrase = 'check what my agent can do'
    look_up(phrase)
    page.select_option('#category', 'Music')
    assert cards.count() == 0
    page.select_option('#category', 'Privacy')
    assert cards.inner_text().startswith('Kokeshi')
    page.click('#saved-only')
    assert cards.count() == 0
    page.click('#saved-only')
    page.locator('.pin:visible').click()
    page.click('#saved-only')
    assert cards.count() == 1
    assert page.evaluate('Object.values(localStorage)') == ['["workshop.html#kokeshi"]']
    for width in (320, 390, 768, 1280):
        page.set_viewport_size({'width': width, 'height': 900})
        assert page.evaluate('document.documentElement.scrollWidth') <= width
    page.locator('.pin:visible').click()
    expect(page.locator('#saved-only')).to_be_focused()
    search.press('Escape')
    assert cards.count() == len(CATALOG)
    assert page.evaluate('localStorage.length + sessionStorage.length') == 0
    assert not problems, problems
    browser.close()
    server.shutdown()
print(f'Passed {len(CATALOG)} exact titles, {swaps} adjacent swaps, {len(cases)} task and typo cases, keyboard, filters, storage and offline checks.')
