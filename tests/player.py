"""Offline playlist tests with synthetic sound and local filename lists."""
import io
import json
import math
import os
from pathlib import Path
import struct
import wave
from playwright.sync_api import sync_playwright, expect

url = (Path(__file__).resolve().parents[1] / 'public' / 'workshop.html').as_uri() + '#shop-music'
errors = []


def restrict(route):
    if route.request.url.startswith(('file:', 'data:', 'blob:')):
        route.continue_()
    else:
        errors.append(route.request.url)
        route.abort()


def track(name, frequency=330):
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(16000)
        out.writeframes(b''.join(struct.pack('<h',int(1800 * math.sin(frequency * i * math.pi / 8000))) for i in range(64000)))
    return {'name':name, 'mimeType':'audio/wav', 'buffer':buf.getvalue()}


def list_file(text):
    return {'name':'playlist.m3u8','mimeType':'audio/x-mpegurl','buffer':text.encode('utf-8')}


def button(label):
    return p.get_by_role('button', name=label, exact=True)


def click(label):
    button(label).click()


def download(label):
    with p.expect_download() as event:
        click(label)
    return Path(event.value.path()).read_bytes()


def playing():
    expect(button('Pause')).to_be_visible()
    expect(p.locator('audio')).to_have_count(1)
    expect(p.locator('#music-time')).to_be_enabled()
    assert p.locator('audio').evaluate('a => !a.paused && a.duration>0 && a.src.startsWith("blob:")')


def playback_end():
    # Skip most of the synthetic sound and let the decoder raise a genuine ended event.
    p.locator('audio').evaluate('a=>a.currentTime=a.duration-0.1')


def reset():
    expect(p.locator('audio')).to_have_count(0)
    expect(button('Stop')).to_be_disabled()


def playlist():
    return p.input_value('#playlist-names').splitlines()


with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
    p = b.new_page(viewport={'width':1280,'height':880})
    p.set_default_timeout(8000)
    p.route('**/*',restrict)
    p.on('pageerror',lambda err:errors.append(str(err)))
    p.add_init_script("""const originalCreate=URL.createObjectURL.bind(URL), originalRelease=URL.revokeObjectURL.bind(URL);
    window.openSoundURLs=new Set();
    URL.createObjectURL=blob=>{const url=originalCreate(blob);
      if(blob.type==='audio/wav') openSoundURLs.add(url);return url;};
    URL.revokeObjectURL=url=>{openSoundURLs.delete(url);originalRelease(url);};""")
    p.goto(url)
    expect(button('Play')).to_be_disabled()
    click('Try example')
    expect(p.locator('#music-queue option')).to_have_count(3)
    reset()
    for width in (320,390,1280):
        p.set_viewport_size({'width':width,'height':880})
        assert p.evaluate('document.documentElement.scrollWidth') <= width
    click('Play')
    playing()
    p.locator('#music-volume').fill('19')
    assert p.locator('audio').evaluate('a=>a.volume') == .19
    click('Pause')
    assert p.locator('audio').evaluate('a=>a.paused')
    p.locator('#music-time').fill('500')
    assert abs(p.locator('audio').evaluate('a=>a.currentTime') - 2.5) < .1
    click('Play')
    click('Next')
    playing()
    assert p.input_value('#music-queue') == '1'
    click('Previous')
    playing()
    assert p.input_value('#music-queue') == '0'
    before = playlist()
    click('Shuffle order')
    after = playlist()
    assert sorted(before) == sorted(after) and before != after and before[0] == after[0]
    playing()
    click('Move down')
    assert p.input_value('#music-queue') == '1' and playlist()[1] == before[0]
    playing()
    click('Move up')
    assert p.input_value('#music-queue') == '0'
    playback_end()
    expect(p.locator('#music-queue')).to_have_value('1')
    playing()
    p.select_option('#music-repeat','one')
    prev = p.locator('audio').evaluate('a=>a.src')
    playback_end()
    expect(p.locator('audio')).not_to_have_attribute('src',prev)
    playing()
    assert p.input_value('#music-queue') == '1'
    p.select_option('#music-repeat','all')
    click('Next')
    playing()
    playback_end()
    expect(p.locator('#music-queue')).to_have_value('0')
    playing()
    click('Stop')
    reset()
    assert p.evaluate('window.openSoundURLs.size') == 0
    p.select_option('#music-repeat','off')
    p.select_option('#music-queue','2')
    click('Play')
    playing()
    playback_end()
    expect(p.locator('audio')).to_have_count(0)
    expect(p.get_by_text('End of playlist.',exact=True)).to_be_visible()
    click('Remove track')
    expect(p.locator('#music-queue option')).to_have_count(2)
    click('Clear queue')
    assert playlist() == []
    names = ['Sunrise.wav','Noon & night.wav']
    files = [track(names[0]),track(names[1],440)]
    p.set_input_files('#playlist-audio',files)
    expect(p.locator('#playlist-names')).to_have_value('\n'.join(names))
    expect(button('Play')).to_be_disabled()
    reset()
    p.check('#music-rights')
    click('Play')
    playing()
    p.uncheck('#music-rights')
    reset()
    assert p.evaluate('window.openSoundURLs.size') == 0
    p.check('#music-rights')
    p.fill('#playlist-title','Morning set')
    p.select_option('#music-repeat','one')
    click('Move down')
    m3u = download('Save M3U8').decode('utf8')
    assert m3u == '#EXTM3U\nNoon & night.wav\nSunrise.wav\n'
    p.locator('#project summary').click()
    draft = download('Save project')
    project=json.loads(draft)
    assert 'music-rights' not in project['fields'] and 'playlist-audio' not in project['fields']
    assert 'blob:' not in draft.decode() and len(draft)<1500
    click('Clear queue')
    p.set_input_files('#open-project',{'name':'set.json','mimeType':'application/json','buffer':draft})
    expect(p.locator('#project-status')).to_contain_text('Project opened')
    assert playlist() == names[::-1]
    assert not p.is_checked('#music-rights') and p.input_value('#playlist-title')=='Morning set'
    assert p.input_value('#music-repeat') == 'one' and p.input_value('#music-volume')=='19'
    p.set_input_files('#playlist-audio',track('Wrong.wav'))
    expect(p.locator('#workspace .bad')).to_contain_text('missing filenames')
    assert playlist() == names[::-1]
    p.set_input_files('#playlist-audio',files)
    expect(p.locator('#workspace .status').first).to_contain_text('Audio added')
    assert playlist() == names[::-1]
    expect(button('Play')).to_be_disabled()
    p.check('#music-rights')
    click('Play')
    playing()
    # A project with an injected URL must not erase the current track or start a request.
    project['fields']['playlist-names'] = 'https://example.invalid/test.wav'
    p.set_input_files('#open-project',{'name':'broken.json','mimeType':'application/json',
                                       'buffer':json.dumps(project).encode()})
    expect(p.locator('#project-status')).to_contain_text('plain audio')
    assert playlist() == names[::-1]
    playing()
    p.set_input_files('#playlist-file',list_file('#EXTM3U\n#EXTINF:2,Example\nSunrise.wav\nNoon & night.wav'))
    expect(p.locator('#playlist-names')).to_have_value('\n'.join(names))
    reset()
    expect(button('Play')).to_be_disabled()
    for text, expected in [('https://example.invalid/music.mp3','plain audio'),('../secret.wav','plain audio'),
                           ('C:\\folder\\track.wav','plain audio'),('<svg onload=alert(1)>.wav','plain audio'),
                           ('One.wav\nOne.wav','only once'),('#EXTM3U\n','1 to 100')]:
        p.set_input_files('#playlist-file',list_file(text))
        expect(p.locator('#workspace .bad')).to_contain_text(expected)
        assert playlist() == names
    p.set_input_files('#playlist-audio',{'name':'junk.wav','mimeType':'audio/wav','buffer':b'wrong header contents'})
    expect(p.locator('#workspace .bad')).to_contain_text('audio header')
    assert playlist()==names
    click('Clear queue')
    p.set_input_files('#playlist-audio',{'name':'bad.wav','mimeType':'audio/wav','buffer':b'RIFF0000WAVEbad bytes'})
    p.check('#music-rights')
    click('Play')
    expect(p.locator('#workspace .bad')).to_contain_text('play')
    reset()
    assert p.evaluate('window.openSoundURLs.size') == 0
    click('Clear queue')
    p.locator('#playlist-file').evaluate('''(picker, text) => {
      const data = new DataTransfer();
      data.items.add(new File([text], 'test.m3u8', {type:'audio/x-mpegurl'}));
      const evt = new DragEvent('drop', {bubbles:true,cancelable:true,dataTransfer:data});
      if(picker.dispatchEvent(evt)) throw Error('Unhandled playlist drop');
    }''',m3u)
    expect(p.locator('#playlist-names')).to_have_value('\n'.join(names[::-1]))
    p.set_input_files('#playlist-audio',files[:1])
    expect(p.locator('#workspace .status').first).to_contain_text('Audio added')
    p.check('#music-rights')
    expect(button('Play')).to_be_disabled()
    click('Next')
    click('Play')
    playing()
    p.evaluate("window.dispatchEvent(new Event('pagehide'))")
    reset()
    assert p.evaluate('window.openSoundURLs.size') == 0
    assert not errors,errors
    b.close()
    print('Local playback, controls, repeats, consent, project relinking, M3U8, rejection and cleanup checks passed.')
