"""Offline playback, project, waveform, MIDI and caption tests for all five music tools."""
from io import BytesIO
from pathlib import Path
from struct import pack, iter_unpack
import json
import math
import os
import wave

from playwright.sync_api import sync_playwright, expect

page = (Path(__file__).resolve().parents[1] / "public/workshop.html").as_uri()


def fixture():
    stream = BytesIO()
    with wave.open(stream, 'wb') as sample:
        sample.setparams((2, 2, 16000, 0, "NONE", ""))
        sample.writeframes(b''.join(pack('<hh', round(8000 * math.sin(i * .112)), 0) for i in range(14400)))
    return stream.getvalue()


def check_wav(data, seconds):
    with wave.open(BytesIO(data)) as wav:
        assert wav.getparams()[:3] == (1, 2, 22050)
        assert abs(wav.getnframes()/wav.getframerate() - seconds) < .001
        samples = [v for (v,) in iter_unpack('<h', wav.readframes(wav.getnframes()))]
        assert samples[-1] == 0 and 100 < max(map(abs, samples)) < 30000


def check_midi(data, beats, bpm):
    assert data[:18] == b'MThd\x00\x00\x00\x06\x00\x00\x00\x01\x01\xe0MTrk'
    assert int.from_bytes(data[18:22], 'big') == len(data)-22
    assert int.from_bytes(data[26:29], 'big') == round(60000000 / bpm)
    assert data[29] == 0 and data[30] == 192
    offset, tick = 32, 0
    playing = set()
    while offset < len(data):
        gap = 0
        while True:
            byte = data[offset]
            offset += 1
            gap = gap * 128 + (byte & 127)
            if byte < 128:
                break
        tick += gap
        kind, n, velocity = data[offset:offset+3]
        offset += 3
        if kind == 255:
            assert (n, velocity) == (47, 0) and offset == len(data)
            break
        assert kind in (128, 144) and n < 128 and velocity < 128
        if kind == 144:
            assert n not in playing
            playing.add(n)
        else:
            playing.remove(n)
    assert not playing and tick == beats * 480


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
    p = browser.new_page()
    p.set_default_timeout(6500)
    errors = []
    p.on('pageerror', lambda err: errors.append(str(err)))

    def local(route):
        if route.request.url.startswith(('file:', 'blob:', 'data:')):
            route.continue_()
        else:
            errors.append(route.request.url)
            route.abort()
    p.route('**/*', local)

    def click(label):
        p.get_by_role('button', name=label, exact=True).click()

    def save(label):
        with p.expect_download() as event:
            click(label)
        return Path(event.value.path()).read_bytes()

    def observe(beats, bpm, midi=True):
        for width in (320, 390, 1200):
            p.set_viewport_size({'width':width,'height':850})
            assert p.evaluate('document.documentElement.scrollWidth') <= width
        click('Play')
        audio = p.locator('#workspace audio')
        expect(audio).to_be_visible()
        expect(p.locator('.music-score [aria-current=true]')).to_have_count(1)
        assert audio.evaluate('e=>!e.paused')
        click('Stop')
        assert audio.evaluate('e=>e.paused')
        data = save('Save WAV')
        check_wav(data, beats * 60 / bpm)
        if midi:
            check_midi(save('Save MIDI'), beats, bpm)
        assert not errors, errors
        return data

    def visit(tool):
        p.goto(page + '#' + tool)
        expect(p.locator('#workspace audio')).to_have_count(1)
        assert not p.locator('#workspace audio').get_attribute('src')

    visit('play-an-instrument')
    p.locator('.music-pads button').first.focus()
    for key in 'adghgsda':
        p.keyboard.press(key)
    expect(p.get_by_text('Tune complete.', exact=False)).to_be_visible()
    first = observe(8, 104)
    p.fill('#melody','C4 D4 X4')
    click('Play')
    expect(p.get_by_text('Beat 3 needs',exact=False)).to_be_visible()
    click('Try example')
    assert first == save('Save WAV')
    print('Keyboard lesson, note validation, playback and deterministic exports passed.')

    visit('song-starter')
    click('Try example')
    observe(16,88)
    sheet = save('Save chord sheet').decode()
    assert '[Bm] Light on my shoulder' in sheet and 'D major' in sheet
    p.select_option('#song-key','C')
    p.select_option('#playing','Sustained chords')
    assert '[Am] Light on my shoulder' in save('Save chord sheet').decode()
    observe(16,88)
    p.fill('#lyrics','word\n'*17)
    click('Play')
    expect(p.get_by_text('Use up to 16 lines',exact=False)).to_be_visible()
    print('Chord transposition, playing styles and lyric alignment passed.')

    visit('sound-keyboard')
    click('Try example')
    built_in = observe(8,112,False)
    p.locator('#workspace summary').click()
    p.set_input_files('#sample', {'name':'bad.wav','buffer':b'RIFF','mimeType':'audio/wav'})
    expect(p.get_by_text('Use a 16-bit PCM WAV with',exact=False)).to_be_visible()
    p.set_input_files('#sample', {'name':'tiny.wav','buffer':fixture(),'mimeType':'audio/wav'})
    expect(p.get_by_text('Pad 1 · tiny.wav')).to_be_visible()
    assert built_in != observe(8,112,False)
    click('Restore Kick')
    assert built_in == save('Save WAV')
    p.fill('#rhythm','11 2')
    click('Play')
    expect(p.get_by_text('Step 1 must be',exact=False)).to_be_visible()
    print('Drums, local WAV substitution, malformed sample and rhythm rejection passed.')

    visit('say-my-name')
    click('Try example')
    original = observe(9,104)
    click('Make name card')
    assert 'MEE-rah' in p.get_by_label('Editable result').input_value()
    p.locator('#project summary').click()
    project = save('Save project')
    assert json.loads(project)['fields']['display-name']=='Mira'
    p.fill('#display-name','Zoë 樂')
    assert original != save('Save WAV')
    p.set_input_files('#open-project',{'name':'name.json','mimeType':'application/json','buffer':project})
    expect(p.locator('#display-name')).to_have_value('Mira')
    assert original == save('Save WAV')
    print('Name melody, card, Unicode input and project restoration passed.')

    visit('sing-along')
    click('Try example')
    observe(16,90)
    lyrics = save('Save lyrics (.srt)').decode()
    assert '00:00:00,000 --> 00:00:00,667\nLittle' in lyrics
    assert '00:00:10,000 --> 00:00:10,667\nagain' in lyrics
    p.fill('#verse','Red blue green')
    click('Play')
    p.locator('#workspace audio').evaluate('a=>{a.pause(); a.currentTime=1.5}')
    expect(p.locator('.music-score [aria-current=true]')).to_have_text('green')
    print('Highlighted lyrics, audio seeking and SRT timing passed.')
    assert not errors, errors
    browser.close()
