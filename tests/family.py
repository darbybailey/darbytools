"""Offline family history smoke tests. All GEDCOM records and locations are synthetic."""
import json
import os
from pathlib import Path
from xml.etree import ElementTree

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1] / 'public' / 'workshop.html'
errors = []


def click(label):
    page.get_by_role('button', name=label, exact=True).click()


def download(label):
    with page.expect_download() as event:
        click(label)
    return Path(event.value.path()).read_text()


def svg_file(label):
    raw = download(label)
    document = ElementTree.fromstring(raw)
    assert document.tag == '{http://www.w3.org/2000/svg}svg'
    assert all(n.tag.split('}')[-1] in ('svg', 'title', 'g', 'path', 'text', 'rect', 'line', 'polygon', 'circle')
               for n in document.iter())
    return raw


def layout():
    for width in (320, 390, 1280):
        page.set_viewport_size({'width': width, 'height': 900})
        assert page.evaluate('document.documentElement.scrollWidth') <= width
        assert page.locator('svg').first.bounding_box()['width'] > 200


def roundtrip():
    page.locator('#project summary').click()
    raw = download('Save project')
    page.reload()
    page.locator('#project summary').click()
    page.set_input_files('#open-project', {'name': 'chart.json', 'mimeType': 'application/json', 'buffer': raw.encode()})
    expect(page.locator('#project-status')).to_contain_text('Project opened')
    return raw


def gedcom(s):
    page.set_input_files('#family-source', {'name': 'example.ged', 'mimeType': 'text/plain', 'buffer': s.encode()})


def fan():
    page.goto(root.as_uri() + '#fan-chart')
    click('Try example')
    layout()
    assert page.locator('svg [role=button]').count() == 15
    page.locator('svg [role=button]').first.press('Enter')
    expect(page.locator('#relative-2')).to_be_focused()
    page.fill('#relative-2', '<demo> & partner')
    assert '&lt;demo&gt; &amp; partner' in svg_file('Save chart SVG')
    data = """0 HEAD
0 @P1@ INDI
1 NAME Casey /Example/
1 FAMC @F1@
1 NOTE PRIVATE-NOTE
0 @P2@ INDI
1 NAME Sam /Test/
0 @P3@ INDI
1 NAME Example /Three/
0 @F1@ FAM
1 HUSB @P2@
1 CHIL @P1@
0 @F2@ FAM
1 WIFE @P3@
1 CHIL @P2@
0 TRLR"""
    gedcom(data)
    click('Fill chart from file')
    assert [page.input_value('#relative-' + str(i)) for i in range(1, 6)] == ['Casey Example', 'Sam Test', '', '', 'Example Three']
    assert 'PRIVATE-NOTE' not in roundtrip()
    assert page.input_value('#relative-5') == 'Example Three'
    gedcom(data.replace('1 CHIL @P2@', '1 CHIL @P1@'))
    click('Fill chart from file')
    expect(page.locator('#workspace')).to_contain_text('Multiple parent families')
    assert page.input_value('#relative-2') == ''
    gedcom(data.replace('1 HUSB @P2@', '1 HUSB @P1@'))
    click('Fill chart from file')
    expect(page.locator('#workspace')).to_contain_text('circular relationship')
    gedcom('no records')
    expect(page.locator('#workspace')).to_contain_text('No individual records')
    assert page.input_value('#relative-1') == 'Casey Example'
    print('Fan Chart passed manual editing, GEDCOM import, ambiguous links, cycles, privacy and export.')


def family_map():
    page.goto(root.as_uri() + '#family-map-through-time')
    click('Try example')
    click('Plot events')
    layout()
    assert page.locator('tbody tr').count() == 4
    click('Earlier date')
    assert page.locator('tbody tr').count() == 3
    raw = svg_file('Save map SVG')
    assert 'invitation' not in raw and '48.86' not in raw
    records = json.loads(download('Save visible GeoJSON'))['features']
    assert len(records) == 3 and records[0]['geometry']['coordinates'] == [0, 50]
    assert all('label' not in item['properties'] for item in records)
    page.check('#exact-places')
    item = json.loads(download('Save visible GeoJSON'))['features'][0]
    assert item['geometry']['coordinates'] == [2.35, 48.86] and item['properties']['label'] == 'Printed invitation'
    raw = roundtrip()
    assert '48.86' in raw and 'exact-places' not in raw
    click('Plot events')
    assert not page.is_checked('#exact-places')
    for bad in ['1900-02-29 | A | 1 | 2', '1911-01-01 | A | 91 | 0', '2000-01-01 | B | 0 | ', '1991-10-09 | C | 1 | 181']:
        page.fill('#events', bad)
        click('Plot events')
        expect(page.locator('#workspace .bad')).to_contain_text('Event 1')
        assert page.locator('#workspace svg').count() == 0
    page.fill('#events', '2000-02-29 | Southern pole | -90 | 180')
    click('Plot events')
    expect(page.locator('#through')).to_be_disabled()
    print('Family Map passed date validation, masking, exact export, range checks and chronology.')


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
    page = browser.new_page()
    page.set_default_timeout(8500)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('request', lambda r: errors.append('Unexpected request') if not r.url.startswith(('file:', 'blob:', 'data:')) else None)
    fan()
    family_map()
    browser.close()
    assert not errors, errors
