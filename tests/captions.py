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
    page.fill('#caption-lines','<i>Markup</i>')
    click('Make timings')
    expect(page.locator('#workspace .bad')).to_contain_text('plain characters')
    assert not errors, errors
    browser.close()
    print('Local caption checks passed. Playback, cue edits, SRT, WebVTT and project restore.')
