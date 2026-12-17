"""Offline browser checks for educational clocks and light travel experiments.
Use synthetic capture only. Reference values are fixed and need no requests.
"""
from pathlib import Path
from time import monotonic
import os
import math
from playwright.sync_api import sync_playwright, expect

url = (Path(__file__).resolve().parents[1]/'public/workshop.html').as_uri()
errors = []


def local(route):
    if route.request.url.startswith(('file:', 'blob:', 'data:')):
        route.continue_()
    else:
        errors.append(route.request.url)
        route.abort()


def seconds(clock):
    h, m, s = map(int, clock.split(':'))
    return h*3600 + m*60 + s


with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None,
                           args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
    p = b.new_page(timezone_id='America/New_York')
    p.set_default_timeout(6000)
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.route('**/*', local)

    def click(label):
        p.get_by_role('button', name=label, exact=True).click()

    def visit(tool):
        p.goto(url+'#'+tool)
        click('Try example')
        for width in (320, 390, 1250):
            p.set_viewport_size({'width':width,'height':840})
            assert p.evaluate('document.documentElement.scrollWidth') <= width

    def results():
        return p.locator('#workspace .metric').all_inner_texts()

    def save(label='Save report'):
        with p.expect_download() as dl:
            click(label)
        return Path(dl.value.path()).read_text('utf-8')

    def when(date, time):
        p.fill('#earth-date', date)
        p.fill('#earth-time', time)

    visit('moon-clock')
    # timeanddate.com, London, December 2, 2026, GMT, rounded to minutes.
    assert abs(seconds(results()[1]+':00') - seconds('00:23:00')) < 300
    assert abs(seconds(results()[2]+':00') - seconds('12:50:00')) < 300
    assert '51.5074' in save()
    # US Naval Observatory dates of primary phases, April and May 2024.
    # Geometric full moon also holds during the March 2025 lunar eclipse.
    for date, time, label, lit in [
        ('2024-04-08','18:21','New moon',0), ('2024-04-15','19:13','First quarter',50),
        ('2024-04-23','23:49','Full moon',100), ('2024-05-01','11:27','Last quarter',50),
        ('2025-03-14','06:59','Full moon',100)]:
        when(date,time)
        assert label in p.inner_text('#workspace')
        assert abs(float(results()[0].split('%')[0])-lit) < .8
    # timeanddate.com Tromsø. Choose interior dates in each continuous run.
    p.fill('#latitude','69.65')
    p.fill('#longitude','18.96')
    for date, direction in [('2026-12-09','below'), ('2026-12-22','above')]:
        when(date,'12:00')
        assert results()[1:3] == ['No rise','No set']
        assert 'stays '+direction in save()
    p.fill('#latitude','91')
    assert not results()
    print('London rise and set, polar horizon, five lunar phases, data validation passed.')

    visit('mars-clock')
    # Mars24 worked examples A and B. Display cursor uses UTC, even in a non-UTC browser.
    assert results()[:2] == ['Mars Sol Date 44795.99976', '23:59:39']
    when('2000-01-06','00:00:22')
    assert results()[1] == '00:00:01' and results()[0].startswith('Mars Sol Date 44796.')
    when('2004-01-03','13:46:31')
    p.fill('#longitude','175.298')
    assert results()[1]=='13:09:55' and results()[4]=='00:51:07'
    for d,t,idx,east in [('2012-08-06','05:17:57',2,137.4416), ('2021-02-18','20:43:38',3,77.45)]:
        when(d,t)
        difference = (seconds(results()[idx])-seconds(results()[1])) % 86400
        assert abs(difference-east*240) <= 1
    assert 'Jezero' in save()
    click('Follow current time')
    click('Freeze time')
    assert p.input_value('#earth-date') != '2021-02-18'
    print('Mars24 midnight rollover, benchmark, landing longitudes and clock controls passed.')

    visit('walk-on-the-moon')
    assert results()[0]=='168.98112 km over 30 days'
    assert '1737.4 km radius' in save()
    p.fill('#walk-days','1')
    p.select_option('#units','km')
    p.fill('#distance',str(2*math.pi*1737.4))
    assert results()[2]=='100%'
    p.fill('#walk-days','1.5')
    assert not results()
    print('Mile conversion, spherical equator and invalid day count passed.')

    visit('message-delay')
    assert '1.282220 s' in results()[0]
    started = monotonic()
    click('Start simulation')
    expect(p.get_by_text('Hello from Earth',exact=True)).to_be_visible()
    assert monotonic() - started >= 1.27
    p.select_option('#trip','2')
    p.select_option('#destination','near')
    p.select_option('#speed','600')
    report = save('Save timing')
    assert str(round(2*54600000/299792.458,6)) in report
    assert 'Hello from Earth' not in report
    click('Start simulation')
    click('Cancel')
    expect(p.locator('#workspace progress')).to_have_js_property('value',0)
    p.select_option('#destination','custom')
    p.fill('#separation','299792.458')
    assert '2.000000 s' in results()[0]
    p.fill('#separation','-10')
    assert p.get_by_role('button', name='Save timing').is_disabled()
    p.fill('#separation','299792.458')
    p.locator('#workspace summary').first.click()
    click('Record up to 10 seconds')
    expect(p.get_by_text('Recording locally',exact=False)).to_be_visible()
    click('Stop recording')
    expect(p.get_by_text('Voice clip ready.',exact=False)).to_be_visible()
    click('Start simulation')
    expect(p.locator('#workspace audio')).to_be_visible()
    click('Remove recording')
    assert not p.locator('#workspace audio').get_attribute('src')
    assert not errors,errors
    b.close()
    print('Measured delay, return path, cancellation, privacy, synthetic microphone and release passed.')
