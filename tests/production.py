"""Local stream calendar, song worksheet and letter browser regressions."""
import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

HOST = (Path(__file__).resolve().parents[1] / 'public' / 'workshop.html').as_uri()


def click(page, label):
    page.get_by_role('button', name=label, exact=True).click()


def download(page, label, filename):
    with page.expect_download(timeout=4000) as event:
        click(page, label)
    assert event.value.suggested_filename == filename
    return Path(event.value.path()).read_bytes().decode('utf-8')


def example(page, slug, action):
    page.goto(HOST+'#'+slug)
    click(page, 'Try example')
    click(page, action)
    editor = page.get_by_label('Editable result', exact=True)
    expect(editor).to_be_visible()
    ids = page.locator('[id]').evaluate_all('(items) => items.map(el=>el.id)')
    assert len(ids) == len(set(ids)), slug
    for width in (320, 390, 1280):
        page.set_viewport_size({'width':width,'height':840})
        assert page.evaluate('document.documentElement.scrollWidth') <= width, (slug,width)
    return editor


def check_stream(page):
    action = 'Build run sheet'
    editor = example(page, 'stream-on-a-schedule', action)
    plan = json.loads(download(page, 'Save plan JSON', 'stream-plan.json'))
    assert plan['startUtc'] == '2027-01-18T00:30:00Z'
    assert plan['endUtc'] == '2027-01-18T01:00:00Z'
    assert plan['setupUtc'] == '2027-01-18T00:15:00Z'
    assert plan['manualStartRequired'] is True
    assert plan['cues'][-1]['startUtc'] == '2027-01-18T00:58:00Z'
    assert 'UTC-05:00' in editor.input_value()
    cal = download(page, 'Save calendar (.ics)', 'stream-plan.ics')
    assert 'UID:'+plan['eventId']+'\r\n' in cal
    assert 'TRIGGER:-PT15M' in cal and 'DTSTART:20270118T003000Z' in cal
    assert cal.count('BEGIN:VEVENT') == 1 and cal.endswith('END:VCALENDAR\r\n')
    page.fill('#streamTitle', 'Show, guest; '+'é東'*28)
    page.select_option('#streamOffset', '345')
    page.fill('#streamTime','00:05')
    page.fill('#streamSetup','0')
    page.fill('#streamCues',r'0 | Check cable A\B')
    cal = download(page, 'Save calendar (.ics)', 'stream-plan.ics')
    assert 'DTSTART:20270116T182000Z' in cal and 'VALARM' not in cal
    assert '\r\n ' in cal and '\n' not in cal.replace('\r\n','')
    assert all(len(line.encode('utf-8')) <= 75 for line in cal.split('\r\n'))
    flat = cal.replace('\r\n ','')
    assert r'SUMMARY:Show\, guest\; '+'é東'*28 in flat and r'Check cable A\\B' in flat
    for cues in ('1 | Late', '0 | Start\n0 | Repeat', '0 | A\n30 | Beyond'):
        page.fill('#streamCues', cues)
        click(page, action)
        expect(page.locator('#workspace .bad').last).to_contain_text('segment')
    print('Stream plan dates, cue validation, offsets and folded iCalendar export passed.')


def check_song(page):
    editor = example(page,'song-paperwork','Make split sheet')
    assert '33.34%' in editor.input_value() and 'Studio catalog' in editor.input_value()
    song = json.loads(download(page,'Save worksheet JSON','song-split-sheet.json'))
    assert sum(row['shareBasisPoints'] for row in song['contributors']) == 10000
    assert song['registrationDestinations'] == ['Studio catalog','Contributor records']
    for rows, message in [
        ('J | Lyrics | 99.99','0.01% remaining'),
        ('J | Lyrics | 90\nR | Music | 11','1.00% over'),
        ('J | Lyrics | 50\nj | Keys | 50','distinct'),
        ('J | Lyrics | 50.333','two decimals'),
        ('J | Lyrics | -2','two decimals'),
        ('J | Lyrics | 1e2','two decimals'),
    ]:
        page.fill('#songShares',rows)
        click(page,'Make split sheet')
        expect(page.locator('#workspace .bad').last).to_contain_text(message)
    page.fill('#songShares','Alex | Words and melody | 100%')
    click(page, 'Make split sheet')
    assert '100.00%' in editor.input_value() and 'Avery' not in editor.input_value()
    editor.fill('Changes for the team')
    assert download(page,'Save text','song-split-sheet.txt') == 'Changes for the team'
    print('Song worksheet totals, contributor validation and editable export passed.')


def check_letter(page):
    editor = example(page, 'speak-a-letter','Make my letter')
    assert editor.input_value().startswith('February 8, 2027\n\nDear Morgan,')
    assert page.locator('audio,video').count() == 0
    editor.fill('Hello,\n\nA letter I edited myself.\n\nLee')
    assert download(page, 'Save text','speak-a-letter.txt') == editor.input_value()
    for size, px in [('large','24px'),('standard','16px')]:
        page.select_option('#letter-size', size)
        assert editor.evaluate('el=>getComputedStyle(el).fontSize') == px
        page.emulate_media(media='print')
        page.locator('#output button').filter(has_text='Print').dispatch_event('click')
        printed = page.evaluate('window.printCheck')
        assert printed['size'] == px and printed['text'] == editor.input_value()
        assert page.locator('#print-draft').count() == 0
        page.emulate_media(media='screen')
    print('Letter print and screen sizes, edits and plain text passed.')


def main():
    if not __debug__:
        raise SystemExit('Run with assertions enabled.')
    errors = []

    def restrict(route):
        if route.request.url.startswith(('file:', 'blob:', 'data:')):
            route.continue_()
        else:
            errors.append('External request')
            route.abort()

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
        p = browser.new_page(timezone_id='America/New_York')
        p.set_default_timeout(4500)
        p.route('**/*', restrict)
        p.on('pageerror', lambda e:errors.append(str(e)))
        # Inspect the exact temporary print document without invoking system dialogs.
        p.add_init_script("""window.print = () => {
          const paper=document.getElementById('print-draft');
          window.printCheck={text:paper.textContent,size:getComputedStyle(paper).fontSize};
        };""")
        check_stream(p)
        check_song(p)
        check_letter(p)
        browser.close()
    assert not errors, errors


if __name__ == '__main__':
    main()
