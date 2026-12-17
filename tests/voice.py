"""Offline browser checks for voice tools. All microphone requests use generated audio."""
import json
import os
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1] / 'public'
APP = (ROOT / 'workshop.html').as_uri()
# An oscillator feeds a real browser encoder through a synthetic MediaStream.
FAKE = """(() => {
  const fake = window.fixture = {mode:'ok', tracks:[], calls:0};
  Object.defineProperty(navigator, 'mediaDevices', {value:{
    getUserMedia: async constraints => {
      if (constraints.video !== false || constraints.audio !== true) throw Error('Wrong request');
      fake.calls++;
      if (fake.mode === 'deny') throw new DOMException('test', 'NotAllowedError');
      const ac = new AudioContext();
      const oscillator = ac.createOscillator();
      oscillator.frequency.value = 220;
      const target = ac.createMediaStreamDestination();
      oscillator.connect(target); oscillator.start(); await ac.resume();
      fake.tracks.push(...target.stream.getTracks());
      fake.contexts = [...(fake.contexts || []), ac];
      if (fake.mode === 'late') return new Promise(resolve=>{fake.grant=()=>resolve(target.stream)});
      return target.stream;
    }
  }});
  fake.hide = hidden => {
    Object.defineProperty(document,'hidden',{configurable:true,value:hidden});
    document.dispatchEvent(new Event('visibilitychange'));
  };
  fake.closed = () => fake.tracks.every(t=>t.readyState==='ended');
  fake.flush = () => Promise.all((fake.contexts||[]).map(ac=>ac.close()));
})();"""


def main():
    failures = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
        page = browser.new_page()
        page.set_default_timeout(15000)
        page.add_init_script(FAKE)
        page.on('pageerror', lambda err: failures.append(str(err)))

        def local(route):
            if route.request.url.startswith(('file:', 'data:', 'blob:')):
                return route.continue_()
            failures.append('Unexpected network request')
            return route.abort()
        page.route('**/*', local)

        def click(label):
            page.get_by_role('button', name=label, exact=True).click()

        def download(label):
            with page.expect_download() as event:
                click(label)
            return event.value.path().read_bytes()

        def widths():
            for width in [320, 390, 1280]:
                page.set_viewport_size({'width':width, 'height':850})
                assert page.evaluate('document.documentElement.scrollWidth') <= width, (name, width)

        permission = page.locator('#voice-permission')
        status = page.locator('#workspace .status').last
        timer = page.get_by_role('timer')
        for name in ['walk-and-talk', 'record-a-relative', 'voice-journal', 'speech-you-can-see']:
            page.goto(APP + '#' + name)
            permission.wait_for()
            widths()
            click('Try example')
            live = name == 'speech-you-can-see'
            if live:
                expect(page.locator('#workspace')).to_contain_text('Example · 22')
            if name == 'voice-journal':
                assert 'peach tree' in download('Save entry').decode()
                click('Clear text')
                expect(page.locator('#journal-note')).to_have_value('')
                click('Try example')
            start = 'Start live display' if live else 'Start recording'
            click(start)
            expect(status).to_contain_text('Confirm permission')
            assert page.evaluate('fixture.calls') == 0
            page.evaluate("fixture.mode='deny'")
            permission.check()
            click(start)
            expect(status).to_contain_text('permission denied')
            expect(permission).not_to_be_checked()
            page.evaluate("fixture.mode='ok'")
            permission.check()
            click(start)
            expect(status).to_contain_text('Microphone on')
            if name == 'walk-and-talk':
                click('Mark this moment')
            if name == 'record-a-relative':
                click('Mark question')
                click('Next question')
                click('Mark question')
            expect(timer).to_have_text(re.compile(r'00:0[1-9] /'))
            if live:
                expect(page.locator('#workspace .metric').last).to_have_text(re.compile(r'2[12]\d Hz.*dBFS'))
                page.evaluate("fixture.hide(true);fixture.hide(false)")
                expect(status).to_contain_text('tab was hidden')
                assert page.evaluate('fixture.closed()')
                assert 'Estimated pitch range' in download('Save readings').decode()
                assert not page.locator('audio').count()
                click('Clear readings')
            else:
                if name == 'walk-and-talk':
                    page.evaluate('fixture.hide(true);fixture.hide(false)')
                else:
                    click('Stop recording')
                player = page.locator('#workspace audio')
                expect(player).to_be_visible()
                assert page.evaluate('fixture.closed()')
                widths()
                audio = download('Save recording')
                assert len(audio) > 512
                assert audio.startswith((b'\x1aE\xdf\xa3', b'OggS')) or audio[4:8] == b'ftyp'
                assert player.evaluate("async a=>{await a.play();a.pause();return a.readyState>=2}")
                if name == 'walk-and-talk':
                    assert 'Robins at the bend' in download('Save walk markers').decode()
                elif name == 'record-a-relative':
                    sheet = download('Save interview index').decode()
                    assert 'childhood kitchen' in sheet and 'Who taught' in sheet
                else:
                    assert 'peach tree' in download('Save entry with audio filename').decode()
                page.locator('#project summary').click()
                data = json.loads(download('Save project'))
                assert 'voice-permission' not in data['fields']
                assert 'blob:' not in str(data) and 'base64' not in str(data)
                click('Discard recording')
                expect(player).to_have_count(0)
            expect(permission).not_to_be_checked()
            page.evaluate("fixture.mode='late'")
            permission.check()
            click(start)
            page.wait_for_function("() => !!fixture.grant")
            page.evaluate('fixture.hide(true);fixture.hide(false);fixture.grant()')
            page.wait_for_function('() => fixture.closed()')
            expect(permission).not_to_be_checked()
            expect(page.locator('#workspace audio')).to_have_count(0)
            page.evaluate('fixture.flush()')
            print(name, 'passed')
        browser.close()
    assert not failures, failures


if __name__ == '__main__':
    main()
