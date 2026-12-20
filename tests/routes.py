"""Exercise the published static files under a prefix with outside traffic blocked."""
import os, json, sys
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]/'public'
class Static(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kw):
        super().__init__(*args,directory=str(root),**kw)
    def do_GET(self):
        if not self.path.startswith('/sample/'):
            return self.send_error(404)
        self.path=self.path[len('/sample'):]
        super().do_GET()
    def log_message(self,*args):
        pass
problems=[]
with ThreadingHTTPServer(('127.0.0.1',0),Static) as server, sync_playwright() as pw:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    site=f'http://127.0.0.1:{server.server_port}/sample/'
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
    p=browser.new_page(viewport={'width':1280,'height':900})
    p.set_default_timeout(8000)
    def restrict(route):
        if route.request.method=='GET' and route.request.url.startswith((site,'data:','blob:')):
            return route.continue_()
        problems.append('Unexpected request '+route.request.url);route.abort()
    p.route('**/*',restrict)
    p.on('pageerror',lambda error:problems.append(str(error)))
    p.on('console',lambda msg:problems.append(msg.text) if msg.type=='error' else None)
    p.on('response',lambda r:problems.append(str(r.status)+' '+r.url) if r.status>=400 else None)
    p.goto(site)
    cards=p.locator('.grid a')
    assert cards.count()==12
    names=cards.locator('h3').all_text_contents()
    for width in (320,390,1280):
        p.set_viewport_size({'width':width,'height':850})
        assert p.evaluate('document.documentElement.scrollWidth')<=width
    p.fill('#query','CSV')
    assert p.locator('.grid a:visible').count()==2
    p.fill('#query','')
    for i,name in enumerate(names):
        try:
            p.goto(site)
            cards.nth(i).click()
            print('Open', name, flush=True)
            if i<8:
                p.wait_for_selector('#results' if name=='What Changed?' else '#root > *')
                assert name in p.locator('body').inner_text()
            else:
                p.wait_for_selector('#tool > *')
                assert p.inner_text('#pname')==name
                assert not p.locator('#couldNotOpen').count()
                if name=='Audio to Video':
                    p.get_by_text('Check browser export without choosing a personal file',exact=True).click()
                    tone = p.get_by_text('Try a three-second test tone',exact=True)
                    tone.wait_for()
                    if '--media' in sys.argv:
                        tone.click()
                        p.get_by_text('Audio ready.',exact=False).first.wait_for()
                        p.get_by_text('Render my video',exact=True).click()
                        with p.expect_download(timeout=20000) as ev:
                            p.get_by_text('Save my video',exact=False).click(timeout=18000)
                        size=Path(ev.value.path()).stat().st_size
                        assert size>1000
                        print('Rendered synthetic tone',size,'bytes')
                        if os.getenv('QA_OUT'):
                            ev.value.save_as(Path(os.environ['QA_OUT'])/'tone.webm')
                if name=='X Live Desk':
                    p.get_by_text('Test recording without camera or microphone access',exact=True).click()
                    take=p.get_by_text('Record a five-second test',exact=True)
                    take.wait_for()
                    if '--media' in sys.argv:
                        take.click()
                        with p.expect_download(timeout=22000) as ev:
                            p.get_by_text('Download program video',exact=True).click(timeout=20000)
                        size=Path(ev.value.path()).stat().st_size
                        if os.getenv('QA_OUT'):
                            ev.value.save_as(Path(os.environ['QA_OUT'])/'studio.webm')
                        with p.expect_download() as ev:
                            p.get_by_text('Save recording receipt',exact=True).click()
                        receipt=json.loads(Path(ev.value.path()).read_text())
                        assert receipt['mode']=='synthetic_browser_test'
                        assert receipt['bytes']==size and size>1000 and receipt['broadcast_verified'] is False
                        print('Recorded synthetic take',size,'bytes')
                if name=='X Skin':
                    p.wait_for_selector('.x-skin-sample')
                    with p.expect_download() as ev:
                        p.locator('a[download]').first.click()
                    assert Path(ev.value.path()).read_bytes()==(root/'creators/downloads/DarbyTools_X_Skin.zip').read_bytes()
                for width in (390,1280):
                    p.set_viewport_size({'width':width,'height':900})
                    assert p.evaluate('document.documentElement.scrollWidth')<=width,(width,p.evaluate('document.documentElement.scrollWidth'))
            p.locator('header a').first.click()
            p.wait_for_selector('.grid a')
        except Exception as exc:
            problems.append(name+': '+str(exc)[:400])
    p.goto(site+'audio-to-video/')
    p.get_by_text('Check browser export without choosing a personal file',exact=True).wait_for()
    assert p.inner_text('#pname')=='Audio to Video'
    p.click('header a[href="#home"]')
    p.locator('#home').wait_for()
    p.locator('a[href="#mic-check"]').first.click()
    p.locator('#page #tool > *').first.wait_for()
    assert p.inner_text('#pname')=='Mic Check'
    browser.close()
    server.shutdown()
if problems:
    raise SystemExit('\n'.join(problems))
print('All 12 routes opened. Search, navigation and extension archive passed. No external requests.')
