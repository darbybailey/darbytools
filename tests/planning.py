"""Offline browser checks for the planning tools. Only synthetic inputs."""
import json
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

base = (Path(__file__).resolve().parents[1] / "public/workshop.html").as_uri()
failures = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
    p = browser.new_page(timezone_id='America/Los_Angeles', viewport={'width': 390, 'height': 850})
    p.set_default_timeout(5000)

    def local(route):
        if route.request.url.startswith(('file:', 'blob:', 'data:')):
            route.continue_()
        else:
            failures.append('Outside request')
            route.abort()

    p.route('**/*', local)
    p.on('pageerror', lambda error: failures.append(str(error)))
    p.on('console', lambda msg: failures.append(msg.text) if msg.type == 'error' else None)

    def click(name):
        p.get_by_role('button', name=name, exact=True).click()

    def output(go):
        click(go)
        return p.locator('#output textarea').input_value()

    def sample(slug, name):
        p.goto('about:blank')
        p.goto(base + '#' + slug)
        click('Try example')
        text = output(name)
        for width in [320, 390, 1280]:
            p.set_viewport_size({'width': width, 'height': 900})
            assert p.evaluate('document.documentElement.scrollWidth') <= width, (slug, width)
        assert text
        with p.expect_download() as download:
            click('Save text')
        assert Path(download.value.path()).read_text() == text
        return text

    invoicing = 'Prepare reminders'
    text = sample('invoice-reminders', invoicing)
    assert 'INV-024' in text and 'INV-025' in text and 'INV-026' not in text and 'INV-027' not in text
    assert text.count('Subject:') == 2
    p.fill('#entries', 'A | Ada | 1200.70 | 2026-05-05 | 2026-05-12')
    assert 'No reminders' in output(invoicing)
    p.fill('#review-day', '2026-05-19')
    assert 'USD 1,200.70' in output(invoicing)
    p.fill('#entries', 'A | Ada | 20.011 | 2026-05-05')
    click(invoicing)
    expect(p.locator('#workspace .status.bad')).to_contain_text('amount')
    p.fill('#entries', 'A | Ada | 20 | 2026-02-30')
    click(invoicing)
    expect(p.locator('#workspace .status.bad')).to_contain_text('real YYYY')
    p.fill('#entries', 'A | Ada | 1 | 2026-02-28\na | D | 1 | 2026-02-28')
    click(invoicing)
    expect(p.locator('#workspace .status.bad')).to_contain_text('unique')
    p.fill('#entries', '')
    p.locator('#workspace summary').first.click()
    p.fill('#item-number', 'INV-012')
    p.fill('#item-name', 'Reese')
    p.fill('#item-price', '9.5')
    p.fill('#item-due', '2026-05-19')
    click('Add invoice')
    assert 'INV-012 | Reese | 9.50 | 2026-05-19' == p.input_value('#entries')
    assert 'is due today' in output(invoicing)
    print('Invoice drafts, suppression, validation, entry helper and download passed')

    bills = 'Make checklist'
    text = sample('bill-minder', bills)
    assert 'USD 100.95' in text and 'Phone' not in text
    p.fill('#entries', 'Utilities | 0.10 | 2028-01-31 | monthly\nOne | 0.20 | 2028-02-29 | once')
    p.fill('#review-day', '2028-02-15')
    p.select_option('#span', '60')
    text = output(bills)
    assert '2028-02-29' in text and '2028-03-31' in text and 'USD 0.40' in text
    p.fill('#entries', 'Rent | 1450 | 2027-01-31 | monthly | 2027-02-28')
    p.fill('#review-day', '2027-02-28')
    text = output(bills)
    assert '1 due · USD 1,450.00' in text and '2027-03-31' in text
    p.fill('#entries', 'B | 5 | 2024-03-03 | weekly')
    p.fill('#review-day', '2024-03-04')
    p.select_option('#span', '7')
    assert 'Sun 2024-03-10' in output(bills)
    print('Bill dates, paid-through, month ends and exact cents passed')

    brief = 'Make weekly brief'
    text = sample('family-calendar-brief', brief)
    assert '13:00 to 14:00' in text and 'Library books due' in text
    assert '09:30' in text and 'Lee, guitar lesson' in text
    p.fill('#week-start', '2026-03-02')
    p.fill('#zone', 'America/New_York')

    def event(start, title, *extra):
        return ['BEGIN:VEVENT', 'DTSTART' + start, 'SUMMARY:' + title, *extra, 'END:VEVENT']

    def upload(lines):
        p.set_input_files('#ics-file', {'name': 'dates.ics', 'mimeType': 'text/calendar',
                                         'buffer': '\r\n'.join(lines).encode()})

    upload(['BEGIN:VCALENDAR',
            *event(';VALUE=DATE:20260301', 'Retreat', 'DTEND;VALUE=DATE:20260304'),
            *event(':20260308T063000Z', 'Early', 'LOCATION:West\\, ', ' gate'),
            *event(':20260308T073000Z', 'Later'),
            *event(';TZID=America/Los_Angeles:20260308T104500', 'Pacific'),
            *event(';TZID=Mars/City:20260308T104500', 'Unknown zone'),
            *event(':20260308T023000', 'Clock gap'),
            *event(':20260308T120000', 'Repeats', 'RRULE:FREQ=WEEKLY', 'UID:A'),
            *event(':20260308T130000', 'Override', 'RECURRENCE-ID:20260308T120000', 'UID:A'),
            *event(':20260308T145000', 'Off', 'STATUS:CANCELLED'),
            *event(':20260309T090000', 'Next week'),
            'END:VCALENDAR'])
    expect(p.locator('#workspace')).to_contain_text('Loaded dates.ics')
    text = output(brief)
    assert text.count('Retreat') == 2 and '2026-03-04' not in text
    assert '01:30 · Early' in text and '03:30 · Later' in text and '13:45 · Pacific' in text
    assert '2 recurring' in text and '2 unsupported' in text and '1 cancelled' in text
    for name in ['Unknown zone', 'Clock gap', 'Repeats', 'Override', 'Off', 'Next week']:
        assert name not in text, name
    calendar = p.input_value('#calendar')
    upload(['not an ics'])
    expect(p.locator('#workspace')).to_contain_text('boundaries')
    assert calendar == p.input_value('#calendar')
    p.fill('#week-start', '2026-11-01')
    p.fill('#calendar', '\n'.join(['BEGIN:VCALENDAR', *event(':20261101T013000', 'Clock repeats'), 'END:VCALENDAR']))
    assert '1 unsupported' in output(brief)
    p.fill('#zone', 'Unsupported/Place')
    click(brief)
    expect(p.locator('#workspace')).to_contain_text('supported time zone')
    print('Calendar file, UTC, named zones, DST, exceptions and all-day boundaries passed')

    work = 'Find the date'
    text = sample('workday-planner', work)
    assert 'Target · Fri 2026-05-29' in text
    p.select_option('#direction', '-1')
    p.fill('#start', '2026-05-29')
    assert 'Target · Fri 2026-05-22' in output(work)
    p.fill('#days', '1')
    p.fill('#start', '2026-05-25')
    p.select_option('#week', '')
    text = output(work)
    assert 'Target · Sun 2026-05-24' in text
    p.locator('#project summary').click()
    with p.expect_download() as download:
        p.click('#save-project')
    project = Path(download.value.path()).read_bytes()
    assert json.loads(project)['draft'] == text
    p.fill('#days', '20')
    p.set_input_files('#open-project', {'name': 'plan.json', 'mimeType':'application/json','buffer':project})
    expect(p.locator('#days')).to_have_value('1')
    assert p.input_value('#output textarea') == text
    print('Working day direction, holidays, weekends and local save/reopen passed')
    p.goto('about:blank')
    p.goto(base + '#meeting-finder')
    click('Try example')
    meet = 'Find meeting times'
    click(meet)
    expect(p.locator('#workspace')).to_contain_text('13:00 to 13:30')
    assert p.locator('#slot option').count() == 15
    p.select_option('#slot', '1')
    expect(p.locator('#workspace')).to_contain_text('13:15 to 13:45')
    for width in [320, 390, 1280]:
        p.set_viewport_size({'width': width, 'height':900})
        assert p.evaluate('document.documentElement.scrollWidth') <= width
    name = 'Weekly, review; ' + 'Café ' * 15
    p.fill('#meeting-title', name)
    assert not p.locator('#slot').count()
    click(meet)
    with p.expect_download() as download:
        click('Save calendar event')
    event = Path(download.value.path()).read_bytes()
    assert max(map(len, event.split(b'\r\n'))) <= 75
    assert b'DTSTART:20260311T130000Z' in event
    p.fill('#meeting-date', '2026-04-01')
    click(meet)
    expect(p.locator('#workspace')).to_contain_text('14:00 to 14:30')
    p.fill('#open1', '16:00')
    click(meet)
    expect(p.locator('#workspace')).to_contain_text('No shared time')
    p.fill('#open1', '18:00')
    click(meet)
    expect(p.locator('#workspace')).to_contain_text('end later')
    p.fill('#city1', 'America/Los_Angeles')
    p.fill('#city2', 'Asia/Tokyo')
    p.fill('#open1', '16:00')
    p.fill('#open2', '08:00')
    click(meet)
    expect(p.locator('#workspace')).to_contain_text('Thu 2026-04-02')
    p.goto('about:blank')
    p.goto(base + '#family-calendar-brief')
    p.fill('#week-start','2026-03-10')
    p.fill('#zone','UTC')
    p.set_input_files('#ics-file', {'name':'meeting.ics','mimeType':'text/calendar','buffer':event})
    expect(p.locator('#workspace')).to_contain_text('Loaded meeting.ics')
    text = output(brief)
    assert name.strip() in text and '13:00 to 13:30' in text
    print('Meeting overlap, day rollover, daylight rules and UTF-8 calendar export/reopen passed')
    assert not failures, failures
    browser.close()
