"""Check manual caption timing, playback and subtitle exports using local inputs."""
from pathlib import Path
import json
import os
from playwright.sync_api import expect, sync_playwright

url = (Path(__file__).resolve().parents[1]/'public'/'workshop.html').as_uri() + '#captions'
errors = []


def local(route):
    if route.request.url.startswith(('file:', 'data:', 'blob:')):
        return route.continue_()
    errors.append(route.request.url)
    route.abort()


def click(label):
    page.get_by_role('button', name=label, exact=True).click()


def save(label):
    with page.expect_download() as event:
        click(label)
    return Path(event.value.path()).read_bytes()


def subtitles(text):
    page.set_input_files('#subtitle-file', {'name':'test.vtt', 'mimeType':'text/vtt',
                                          'buffer':text.encode('utf-8')})


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None)
    page = browser.new_page(viewport={'width':390, 'height':850})
    page.set_default_timeout(9000)
    page.on('pageerror',lambda err:errors.append(str(err)))
    page.route('**/*',local)
    page.goto(url)
    click('Try example')
    expect(page.locator('video')).to_be_visible()
    for width in (320,390,1280):
        page.set_viewport_size({'width':width,'height':900})
        assert page.evaluate('document.documentElement.scrollWidth') <= width
    assert page.input_value('#caption-seconds') == '6'
    assert page.locator('video').evaluate('v=>v.textTracks[0].cues.length') == 3
    page.get_by_text('Split or merge captions', exact=True).click()
    undo = page.get_by_role('button', name='Undo split or merge')
    split = page.get_by_role('button', name='Split caption', exact=True)
    merge = page.get_by_role('button', name='Merge with next')
    expect(undo).to_be_disabled()
    for width in (320, 390, 1280):
        page.set_viewport_size({'width':width,'height':900})
        assert page.evaluate('document.documentElement.scrollWidth') <= width
    page.locator('video').evaluate('v=>{v.pause(); v.currentTime=1.25}')
    click('Use playhead')
    assert page.input_value('#cue-time') == '1.250'
    page.fill('#cue-text', 'First stop  Next stop')
    page.select_option('#cue-break', label='3 · Next stop')
    split.press('Enter')
    expect(page.locator('#cue-choice')).to_be_focused()
    assert page.input_value('#cue-text') == 'Next stop'
    assert page.input_value('#cue-in') == '1.250'
    assert page.locator('video').evaluate('v=>v.textTracks[0].cues.length') == 4
    assert b'00:00:01,250 --> 00:00:02,000\nNext stop' in save('Save SRT')
    undo.click()
    assert page.input_value('#cue-text') == 'First stop  Next stop'
    expect(undo).to_be_disabled()
    click('Try example')
    expect(page.locator('video')).to_be_visible()
    click('Play this cue')
    expect(page.locator('.metric').first).to_contain_text('low chime')
    page.locator('video').evaluate('v=>{v.pause(); v.currentTime=1.5}')
    click('End here')
    click('Apply edit')
    page.select_option('#cue-choice','1')
    assert page.input_value('#cue-in') == '1.500'
    page.fill('#cue-text','Bridge & bells')
    page.select_option('#cue-choice','0')
    page.select_option('#cue-choice','1')
    assert page.input_value('#cue-text') == 'Bridge & bells'
    srt = save('Save SRT').decode('utf-8')
    assert '00:00:01,500 --> 00:00:04,000\nBridge & bells' in srt
    vtt = save('Save WebVTT').decode('utf-8')
    assert vtt.startswith('WEBVTT\n\n1\n')
    assert '00:00:01.500 --> 00:00:04.000\nBridge &amp; bells' in vtt
    subtitles('WEBVTT\n\n00:00.000 --> 00:03.500\nOpening\n\n00:03.000 --> 00:05.000\nClosing')
    expect(page.locator('#workspace .bad')).to_contain_text('overlap')
    assert save('Save SRT').decode('utf-8') == srt
    page.fill('#cue-out','1.000')
    click('Apply edit')
    expect(page.locator('#workspace .bad')).to_contain_text('Start before')
    click('Remove clip')
    page.fill('#caption-lines','One\nTwo more words')
    page.fill('#caption-seconds','60.004')
    page.select_option('#caption-weight','words')
    click('Make timings')
    assert '00:00:15,001 --> 00:01:00,004' in save('Save SRT').decode('utf-8')
    subtitles(vtt)
    expect(page.locator('#cue-sheet')).to_have_value(srt)
    page.locator('#project summary').click()
    project=save('Save project')
    assert json.loads(project)['fields']['cue-sheet']==srt
    page.fill('#caption-lines','Unused text')
    page.set_input_files('#open-project',{'name':'sample.json','mimeType':'application/json','buffer':project})
    expect(page.locator('#project-status')).to_contain_text('Project opened')
    assert save('Save WebVTT').decode('utf-8')==vtt
    assert 'cue-time' not in json.loads(project)['fields']
    assert 'cue-break' not in json.loads(project)['fields']
    expect(undo).to_be_disabled()
    expect(page.get_by_role('button',name='Use playhead')).to_be_disabled()
    subtitles('WEBVTT\n\n00:00.000 --> 00:01.500\nAlpha Beta\n\n00:01.500 --> 00:02.000\nGamma')
    expect(page.locator('#cue-text')).to_have_value('Alpha Beta')
    assert page.input_value('#cue-time') == '0.750'
    before = save('Save WebVTT')
    for bad in ['', '0', '1.5', '0.0005']:
        page.fill('#cue-time',bad)
        split.click()
        expect(page.locator('#workspace .bad')).to_contain_text('strictly inside')
        assert save('Save WebVTT') == before
    page.fill('#cue-time','0.001')
    split.click()
    assert page.input_value('#cue-in') == '0.001'
    expect(split).to_be_disabled()
    page.select_option('#cue-choice','0')
    merge.click()
    assert save('Save WebVTT') == before
    undo.click()
    expect(page.locator('#cue-choice option')).to_have_count(3)
    page.select_option('#cue-choice','2')
    expect(merge).to_be_disabled()
    subtitles('WEBVTT\n\n00:00.000 --> 00:00.900\nOne\n\n00:01.000 --> 00:02.000\nTwo')
    expect(page.locator('#cue-text')).to_have_value('One')
    page.fill('#cue-text','Draft text')
    original = page.input_value('#cue-sheet')
    merge.click()
    expect(page.locator('#workspace .bad')).to_contain_text('gap')
    assert page.input_value('#cue-text') == 'Draft text' and page.input_value('#cue-sheet') == original
    page.fill('#cue-out','1.000')
    page.fill('#cue-text','x'*300)
    merge.click()
    expect(page.locator('#workspace .bad')).to_contain_text('300 plain characters')
    assert page.input_value('#cue-sheet') == original
    page.fill('#caption-lines','One two\n'*300)
    page.fill('#caption-seconds','60')
    click('Make timings')
    expect(page.locator('#cue-choice option')).to_have_count(300)
    expect(split).to_be_disabled()
    page.fill('#caption-lines','<i>Markup</i>')
    click('Make timings')
    expect(page.locator('#workspace .bad')).to_contain_text('plain characters')
    assert not errors, errors
    browser.close()
    print('Local caption checks passed. Playback, cue edits, SRT, WebVTT and project restore.')
