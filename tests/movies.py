"""Local, synthetic movie tests with real Chromium recording and playback."""
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
import io
import json
import math
import os
import shutil
import struct
import subprocess
import tempfile
import wave

studio = (Path(__file__).resolve().parents[1] / 'public' / 'workshop.html').as_uri()
outside = []
errors = []


def block_external(route):
    if route.request.url.startswith(('file:', 'blob:', 'data:')):
        return route.continue_()
    outside.append(route.request.url)
    route.abort()


def wav():
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as stream:
        stream.setnchannels(1)
        stream.setsampwidth(2)
        stream.setframerate(16000)
        stream.writeframes(b''.join(struct.pack('<h', int(4800 * math.sin(i * math.pi / 20)))
                                   for i in range(50000)))
    return {'name': 'tone.wav', 'mimeType': 'audio/wav', 'buffer': buf.getvalue()}


def geo_file(obj):
    return {'name': 'route.geojson', 'mimeType': 'application/geo+json',
            'buffer': json.dumps(obj).encode()}


def render(page, target, audio, dimensions):
    click('Render video')
    try:
        page.locator('#output video').wait_for(timeout=45000)
    except Exception:
        print(page.locator('#workspace').inner_text())
        raise
    with page.expect_download() as event:
        click('Save video')
    movie = event.value
    assert movie.suggested_filename.startswith(target + '.')
    path = Path(movie.path())
    assert path.stat().st_size > 1000
    if os.environ.get('MOVIE_TEST_OUTPUT'):
        dst = Path(os.environ['MOVIE_TEST_OUTPUT'])
        dst.mkdir(exist_ok=True, parents=True)
        movie.save_as(dst / movie.suggested_filename)
    player = page.locator('#output video')
    assert player.evaluate("""async video=>{
      video.muted=true;
      await video.play();
      const dims=[video.videoWidth,video.videoHeight];
      video.pause();
      return dims;
    }""") == dimensions
    if shutil.which('ffprobe'):
        info = subprocess.check_output([
            'ffprobe', '-v', 'error', '-show_entries',
            'stream=codec_type,width,height,nb_read_frames', '-count_frames', '-of', 'json', str(path)
        ])
        tracks = json.loads(info)['streams']
        assert [t['codec_type'] for t in tracks].count('audio') == int(audio), tracks
        video = next(t for t in tracks if t['codec_type'] == 'video')
        assert [video['width'], video['height']] == dimensions and int(video['nb_read_frames']) >= 5, tracks
        # A playable header is insufficient. Verify that both seconds have pictures.
        instants = json.loads(subprocess.check_output([
            'ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_frames',
            '-show_entries', 'frame=pts_time', '-of', 'json', str(path)
        ]))['frames']
        times = [float(frame['pts_time']) for frame in instants]
        assert times[0] < .3 and 1.7 <= times[-1] <= 2.3, times
        assert max(b-a for a,b in zip(times,times[1:])) < .65, times
        if len(times)==24 and abs(times[-1] - 23/12)<.002:
            assert all(abs(t-i/12) < .002 for i,t in enumerate(times)), times
        if audio and shutil.which('ffmpeg'):
            pcm = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(path),
                                           '-map', '0:a:0', '-ac', '1', '-f', 's16le', '-'])
            assert any(abs(x[0]) > 100 for x in struct.iter_unpack('<h', pcm[:8000])), 'Silent opening'
            assert any(abs(x[0]) > 100 for x in struct.iter_unpack('<h', pcm[-8000:])), 'Silent ending'
    print(movie.suggested_filename, path.stat().st_size, 'bytes, playable', dimensions, 'audio', audio)
    return path


with sync_playwright() as pw, tempfile.TemporaryDirectory() as scratch:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
    p = browser.new_page(viewport={'width': 1280, 'height': 900})
    p.set_default_timeout(8000)
    p.route('**/*', block_external)
    p.on('pageerror', lambda e: errors.append(str(e)))

    def command(name):
        return p.get_by_role('button', name=name, exact=True)

    def click(name):
        command(name).click()

    def open_tool(slug):
        p.goto(studio + '#' + slug)
        expect(p.locator('h1')).to_have_text('Picture Show' if slug == 'picture-show' else 'Flyover Video')
        expect(command('Render video')).to_be_disabled()
        click('Try example')
        expect(command('Render video')).to_be_enabled()
        for w in [320, 390, 1280]:
            p.set_viewport_size({'width': w, 'height': 900})
            assert p.evaluate('document.documentElement.scrollWidth') <= w
        if os.environ.get('MOVIE_TEST_OUTPUT'):
            dst = Path(os.environ['MOVIE_TEST_OUTPUT'])
            dst.mkdir(exist_ok=True, parents=True)
            p.locator('canvas').screenshot(path=str(dst / (slug + '.png')))
        original = p.locator('canvas').evaluate('c=>c.toDataURL()')
        p.locator('#movie-position').fill('700')
        assert original != p.locator('canvas').evaluate('c=>c.toDataURL()')
        click('Preview')
        expect(command('Stop')).to_be_enabled()
        click('Stop')
        expect(command('Render video')).to_be_enabled()
        click('Render video')
        p.evaluate("""()=>{
          Object.defineProperty(document,'hidden',{configurable:true,value:true});
          document.dispatchEvent(new Event('visibilitychange'));
          delete document.hidden;
        }""")
        expect(command('Render video')).to_be_enabled()
        expect(p.locator('#output video')).to_have_count(0)

    open_tool('picture-show')
    p.locator('#source-file').evaluate("""async node=>{
      const data=new DataTransfer();
      for(const [i,type] of ['image/png','image/jpeg','image/webp'].entries()){
        const canvas=document.createElement('canvas');
        canvas.width=80;canvas.height=60;
        const ctx=canvas.getContext('2d');
        ctx.fillStyle=['#e0b33a','#161b36','#ee76b1'][i];
        ctx.fillRect(0,0,80,60);
        const blob=await new Promise(r=>canvas.toBlob(r,type));
        data.items.add(new File([blob],'slide-'+i,{type}));
      }
      node.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:data}));
    }""")
    expect(p.get_by_text('3. slide-2', exact=True)).to_be_visible()
    command('Earlier').first.click()
    expect(p.get_by_text('1. slide-1', exact=True)).to_be_visible()
    command('Remove').last.click()
    p.set_input_files('#source-file', {'name':'bad.png','mimeType':'image/png','buffer':b'bad'})
    expect(p.locator('#workspace .bad')).to_contain_text('JPEG')
    expect(p.get_by_text('1. slide-1', exact=True)).to_be_visible()
    p.fill('#movie-length','1')
    p.fill('#movie-title','Color test')
    p.select_option('#movie-shape','tall')
    p.set_input_files('#soundtrack',wav())
    render(p,'picture-show',True,[720,1280])
    click('Remove audio')
    expect(p.locator('#output video')).to_have_count(0)

    open_tool('flyover-video')
    stops = p.get_by_label('Jump to waypoint', exact=True)
    position = p.locator('#route-position')
    labels = command('Save waypoint WebVTT')
    p.fill('#waypoints','179,0,Start\n180,0,Bridge & Bay\n-179,0,End')
    stops.focus()
    stops.press('End')
    expect(position).to_contain_text('179.0000°W')
    assert p.input_value('#movie-position') == '1000'
    stops.press('ArrowUp')
    expect(position).to_contain_text('Bridge & Bay')
    expect(position).to_contain_text('111 km of 222 km')
    assert p.input_value('#movie-position') == '500'
    assert 'Bridge & Bay' in p.get_attribute('#movie-position','aria-valuetext')
    p.locator('#movie-position').press('Home')
    assert stops.input_value() == ''
    expect(position).to_contain_text('179.0000°E')
    p.fill('#waypoints','0,0,A\n1,0,B\n1,0,C\n4,0,D')
    stops.select_option('2')
    expect(position).to_contain_text('C · 0.0000°N 1.0000°E')
    assert p.input_value('#movie-position') == '326'
    click('Preview')
    expect(stops).to_be_disabled()
    expect(labels).to_be_disabled()
    click('Stop')
    expect(stops).to_be_enabled()
    p.fill('#waypoints','0,0,<b>Example</b>\n1,0,Last')
    assert not position.locator('b').count()
    labels.click()
    expect(p.locator('#workspace .bad')).to_contain_text('angle brackets')
    p.fill('#movie-length','90')
    p.set_input_files('#source-file',geo_file({'type':'LineString','coordinates':[[i/10,0] for i in range(400)]}))
    expect(p.locator('#route-stop option')).to_have_count(401)
    labels.click()
    expect(p.locator('#workspace .bad')).to_contain_text('300 cues')
    p.fill('#waypoints','0,0\n0,95')
    expect(stops).to_be_disabled()
    expect(labels).to_be_disabled()
    expect(position).to_be_empty()
    assert p.get_attribute('#movie-position','aria-valuetext') is None
    expect(command('Render video')).to_be_disabled()
    p.fill('#waypoints','-1,0\n-1,0')
    expect(command('Render video')).to_be_disabled()
    p.set_input_files('#source-file', geo_file({'type':'LineString','coordinates':[[179,0],[-179,0]]}))
    expect(p.locator('#workspace .status').last).to_contain_text('222 km')
    p.set_input_files('#source-file',geo_file({'type':'LineString','coordinates':[[0,0],[1,None]]}))
    expect(p.locator('#workspace .bad')).to_contain_text('Point 2')
    expect(p.locator('#workspace .status').last).to_contain_text('222 km')
    p.set_input_files('#source-file',geo_file({'type':'FeatureCollection','features':[
        {'type':'Feature','geometry':{'type':'Point','coordinates':pair},'properties':{'name':name}}
        for pair,name in [([179,0],'Start'),([180,0],'Bridge & Bay'),([-179,0],'End')]]}))
    expect(p.locator('#workspace .status').last).to_contain_text('3 points')
    p.fill('#movie-length','2')
    p.fill('#movie-credit','Example survey')
    p.locator('#project summary').click()
    with p.expect_download() as event:
        click('Save project')
    project = Path(scratch) / 'route.json'
    event.value.save_as(project)
    assert 'route-stop' not in json.loads(project.read_bytes())['fields']
    p.fill('#waypoints','')
    p.set_input_files('#open-project',project)
    expect(p.locator('#workspace .status').last).to_contain_text('3 points')
    assert p.input_value('#movie-credit') == 'Example survey'
    render(p,'flyover-video',False,[1280,720])
    p.select_option('#movie-resolution','small')
    assert p.locator('canvas').evaluate('c=>[c.width,c.height]') == [640,360]
    stops.select_option('1')
    expect(position).to_contain_text('Bridge & Bay')
    # Observe waypoint labels painted on the real encoder canvas.
    p.locator('canvas').evaluate('''canvas=>{
      const ctx=canvas.getContext('2d'), draw=ctx.fillText.bind(ctx);
      canvas.labels=[];
      ctx.fillText=(text,...args)=>{
        if (['Start','Bridge & Bay','End'].includes(text)) canvas.labels.push(text);
        draw(text,...args);
      };
    }''')
    movie = render(p,'flyover-video',False,[640,360])
    with p.expect_download() as event:
        labels.click()
    vtt = Path(event.value.path()).read_bytes()
    assert vtt == (b'WEBVTT\n\n1\n00:00:00.000 --> 00:00:00.667\nStart\n\n'
                   b'2\n00:00:00.667 --> 00:00:01.333\nBridge &amp; Bay\n\n'
                   b'3\n00:00:01.333 --> 00:00:02.000\nEnd\n')
    painted = p.locator('canvas').evaluate('c=>c.labels')
    if len(painted) == 25:  # Initial seek followed by 24 WebCodecs frames
        assert painted[1:] == ['Start']*8 + ['Bridge & Bay']*8 + ['End']*8
    print('Waypoint labels painted including initial seek:', len(painted))
    expect(p.locator('#output video')).to_be_visible()
    p.goto(studio + '#captions')
    p.set_input_files('#caption-media',{'name':'route.webm','mimeType':'video/webm','buffer':movie.read_bytes()})
    expect(p.locator('#workspace video')).to_be_visible()
    p.set_input_files('#subtitle-file',{'name':'route.vtt','mimeType':'text/vtt','buffer':vtt})
    p.select_option('#cue-choice','1')
    assert p.input_value('#cue-text') == 'Bridge & Bay'
    with p.expect_download() as export:
        click('Save WebVTT')
    assert Path(export.value.path()).read_bytes() == vtt
    # Correct a route label without re-rendering or sharing the movie.
    p.get_by_text('Split or merge captions',exact=True).click()
    p.fill('#cue-text','Bridge crossing')
    p.fill('#cue-time','1.000')
    click('Split caption')
    assert p.input_value('#cue-text') == 'crossing'
    assert p.locator('#workspace video').evaluate('v=>v.textTracks[0].cues.length') == 4
    with p.expect_download() as event:
        click('Save SRT')
    edited = Path(event.value.path()).read_bytes()
    assert b'00:00:00,667 --> 00:00:01,000\nBridge' in edited
    assert b'00:00:01,000 --> 00:00:01,333\ncrossing' in edited
    p.locator('#project summary').click()
    with p.expect_download() as event:
        click('Save project')
    stored = Path(event.value.path()).read_bytes()
    click('Undo split or merge')
    expect(p.locator('#cue-choice option')).to_have_count(3)
    p.set_input_files('#open-project',{'name':'edit.json','mimeType':'application/json','buffer':stored})
    expect(p.locator('#project-status')).to_contain_text('Project opened')
    expect(p.locator('#workspace video')).to_be_hidden()
    expect(command('Undo split or merge')).to_be_disabled()
    with p.expect_download() as event:
        click('Save SRT')
    assert Path(event.value.path()).read_bytes() == edited
    assert not outside and not errors, (outside, errors)
    browser.close()
    print('Local movie tests passed with synthetic inputs and no external requests.')
