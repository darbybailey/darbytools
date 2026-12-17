"""Offline Chromium checks. Motion and microphone input are synthetic throughout."""
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
import os
import wave
from array import array

url = (Path(__file__).resolve().parents[1] / 'public/workshop.html').as_uri()
errors = []
mocks = """
window.permissions = 0
window.motionListeners = new Set()
window.grant = 'granted'
const add = window.addEventListener.bind(window), remove = window.removeEventListener.bind(window)
window.addEventListener = (name, handler, options) => {
  if (name === 'devicemotion') { motionListeners.add(handler); return }
  add(name, handler, options)
}
window.removeEventListener = (name, handler, options) => {
  if (name === 'devicemotion') { motionListeners.delete(handler); return }
  remove(name, handler, options)
}
Object.defineProperty(window, 'DeviceMotionEvent', {value:{
  async requestPermission() { permissions++; return grant }
},configurable:true})
window.emitMotion = x => {
  const e = new Event('devicemotion')
  Object.defineProperty(e,'accelerationIncludingGravity',{value:{x,y:0,z:9.8}})
  for (const listener of motionListeners) listener(e)
}
window.visibility = hidden => {
  Object.defineProperty(document, 'hidden', {value:hidden,configurable:true})
  document.dispatchEvent(new Event('visibilitychange'))
}
window.clips = []
if (navigator.mediaDevices) {
  const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  navigator.mediaDevices.getUserMedia = async opts => {
    if (opts.video || !opts.audio) throw Error('unexpected permission')
    permissions++
    if (window.denyAudio) throw Error('denied')
    const stream = await get(opts)
    clips.push(...stream.getTracks())
    if (window.delayAudio) await new Promise(r=>window.allowAudio=r)
    return stream
  }
}
"""


def local(route):
    if route.request.url.startswith(('file:', 'blob:', 'data:')):
        route.continue_()
    else:
        errors.append(route.request.url)
        route.abort()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None,
                                 args=['--use-fake-device-for-media-stream',
                                       '--use-fake-ui-for-media-stream'])
    p = browser.new_page()
    p.set_default_timeout(6500)
    p.route('**/*', local)
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script(mocks)

    def button(label):
        return p.get_by_role('button', name=label, exact=True)

    def click(label):
        button(label).click()

    def visit(tool):
        p.goto(url+'#'+tool)
        click('Try example')
        for width in (320, 390, 1150):
            p.set_viewport_size({'width': width, 'height': 980})
            assert p.evaluate('document.documentElement.scrollWidth') <= width
        assert p.evaluate('permissions') == 0

    def status(part):
        expect(p.locator('#workspace .status')).to_contain_text(part,timeout=6500)

    def download(label):
        with p.expect_download() as dl:
            click(label)
        return Path(dl.value.path())

    def listeners(n):
        assert p.evaluate('motionListeners.size') == n

    def wait_for(predicate):
        # page.wait_for_function uses eval, which the workshop CSP disallows.
        for _ in range(150):
            if p.evaluate(predicate):
                return
            p.wait_for_timeout(40)
        raise AssertionError(predicate)

    def released():
        wait_for('clips.length && clips.every(t=>t.readyState==="ended")')

    visit('shake-together')
    status('Example complete')
    listeners(0)
    assert button('Save turns').is_disabled()
    click('Use taps')
    for _ in range(6):
        click('Tap once')
    status('Turn complete')
    assert p.evaluate('permissions') == 0
    p.evaluate('grant="denied"')
    click('Use motion sensor')
    status('Motion permission unavailable')
    listeners(0)
    p.evaluate('grant=new Promise(r=>window.accept=r); undefined')
    click('Use motion sensor')
    p.evaluate('visibility(true);accept("granted");visibility(false)')
    listeners(0)
    p.evaluate('grant="granted"')
    click('Use motion sensor')
    listeners(1)
    p.evaluate('emitMotion(0)')
    for i in range(6):
        p.wait_for_timeout(325)
        p.evaluate('emitMotion('+str(1-i%2)+')')
    status('Turn complete')
    listeners(0)
    assert download('Save turns').read_text().splitlines() == [
        'turn,mode,pulses','1,Taps,6','2,Sensor,6']
    click('Clear turns')
    assert button('Save turns').is_disabled()
    click('Use motion sensor')
    p.evaluate('emitMotion(null)')
    status('Motion readings unavailable')
    listeners(0)
    print('Shake Together passed. Demo, taps, permission races, motion, cleanup and CSV.')

    visit('hold-still')
    status('Example complete')
    click('Use pointer')
    box=button('Press and hold here').bounding_box()
    p.mouse.move(box['x']+20, box['y']+10)
    p.mouse.down()
    p.mouse.up()
    status('Hold for four seconds')
    click('Use pointer')
    p.mouse.move(box['x']+20, box['y']+10)
    p.mouse.down()
    p.mouse.move(box['x']+90, box['y']+10)
    status('Round complete')
    p.mouse.up()
    assert '1,Pointer,0' in download('Save turns').read_text()
    click('Use motion sensor')
    p.evaluate('emitMotion(0); visibility(true); visibility(false)')
    listeners(0)
    status('Turn stopped')
    click('Use motion sensor')
    p.evaluate('emitMotion(0); window.loop=setInterval(()=>emitMotion(0),95)')
    status('Round complete')
    p.evaluate('clearInterval(loop)')
    listeners(0)
    assert '2,Sensor,100' in download('Save turns').read_text()
    print('Hold Still passed. Simulated, pointer drift, early release, hidden tab and steady turns.')

    visit('your-voice-on-mars')
    status('Example tones ready')
    p.select_option('#mars-distance','1')
    assert '4 ms on Mars' in p.inner_text('#workspace')
    levels = []
    for meters in (1,20):
        p.select_option('#mars-distance',str(meters))
        with wave.open(str(download('Save simulation WAV'))) as f:
            assert (f.getframerate(), f.getnchannels(), f.getsampwidth()) == (22050, 1, 2)
            delay=int(.5+22050*meters/240)
            assert f.getnframes() == 44100 + delay
            assert not any(f.readframes(delay))
            data=array('h', f.readframes(44100))
            levels.append(sum(x*x for x in data))
    assert levels[0] > 3*levels[1] > 0
    click('Remove recording')
    assert p.locator('audio[src]').count() == 0
    p.evaluate('window.denyAudio=true')
    click('Record a sentence')
    status('Microphone unavailable')
    p.evaluate('window.denyAudio=false;window.delayAudio=true')
    click('Record a sentence')
    wait_for('window.allowAudio !== undefined')
    click('Stop recording')
    p.evaluate('allowAudio();window.delayAudio=false')
    released()
    click('Record a sentence')
    status('Recording locally')
    p.evaluate('visibility(true);visibility(false)')
    status('Recording canceled')
    released()
    click('Record a sentence')
    status('Recording locally')
    p.wait_for_timeout(600)
    click('Stop recording')
    status('Your clip is ready')
    released()
    assert p.locator('audio[src]').count() == 2
    click('Remove recording')
    assert p.locator('audio[src]').count() == 0
    click('Record a sentence')
    status('Recording locally')
    expect(p.locator('#workspace .status')).to_contain_text('Your clip is ready',timeout=12000)
    released()
    wait_for('document.querySelector("audio").readyState>0')
    assert 7 < p.locator('audio').first.evaluate('a=>a.duration') <= 8
    click('Remove recording')
    assert not errors,errors
    print('Your Voice on Mars passed. WAV, delay, attenuation, mic denial, stale permission, release and cap.')
    browser.close()
