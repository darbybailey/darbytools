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
    size_expected = cards.count()
    catalog = json.loads((root/'tools.json').read_text())['tools']
    assert size_expected == len(catalog) and size_expected >= 80
    urls = cards.evaluate_all("nodes=>nodes.map(n=>n.getAttribute('href'))")
    assert len(set(urls)) == size_expected
    names=cards.locator('h2').all_text_contents()
    assert names==[item['name'] for item in catalog]
    assert urls==[item['href'] for item in catalog]
    for width in (320,390,1280):
        p.set_viewport_size({'width':width,'height':850})
        assert p.evaluate('document.documentElement.scrollWidth')<=width
    p.fill('#query','CSV')
    assert p.locator('.grid a:visible').count()==2
    p.fill('#query','')
    assert p.locator('h1').inner_text()=='Darby Tools'
    assert p.locator('body').evaluate("e=>getComputedStyle(e).backgroundColor")=='rgb(11, 14, 28)'
    p.fill('#query','meal plan')
    assert p.locator('.card:visible h2').inner_text()=='This Week’s Food'
    p.press('#query','Escape')
    assert p.locator('.card:visible').count()==size_expected
    p.fill('#query','no match possible')
    p.click('#clear')
    assert p.locator('.card:visible').count()==size_expected and p.input_value('#query')==''
    p.fill('#query','remove pauses')
    p.press('#query','Enter')
    p.wait_for_selector('#root > *')
    assert 'Trim the Silence' in p.inner_text('#title')
    p.goto(site)
    p.click('a[href="#privacy"]')
    assert p.locator('#privacy p').first.is_visible()
    p.select_option('#category','Music')
    assert p.locator('.card:visible').count()>=5
    p.locator('.pin:visible').first.click()
    p.select_option('#category','')
    p.reload()
    p.click('#saved-only')
    assert p.locator('.card:visible').count()==1
    p.locator('.pin:visible').first.click()
    assert p.locator('.card:visible').count()==0
    p.click('#clear')
    assert p.locator('.card:visible').count()==size_expected
    for i,name in enumerate(names):
        try:
            if p.url!=site and p.url!=site+'index.html': p.goto(site)
            assert cards.nth(i).get_attribute('href') == urls[i], 'Unexpected catalog order'
            cards.nth(i).click()
            print('Open', name, flush=True)
            if urls[i].startswith('workshop.html#'):
                p.wait_for_selector('#workspace > .panel:visible')
                assert p.inner_text('#tool-heading')==name, p.inner_text('#tool-heading')
                assert p.locator('#project summary').is_visible()
                duplicate_ids=p.locator('[id]').evaluate_all('nodes=>nodes.map(n=>n.id).filter((id,i,ids)=>ids.indexOf(id)!==i)')
                assert not duplicate_ids, duplicate_ids
            elif name not in ('Mic Check','Audio to Video','X Skin','X Live Desk'):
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
            assert p.locator('header a').first.inner_text().strip()=='Darby Tools'
            assert p.locator('body').evaluate("e=>getComputedStyle(e).backgroundColor")=='rgb(11, 14, 28)'
            for width in (320,390,1280):
                p.set_viewport_size({'width':width,'height':900})
                assert p.evaluate('document.documentElement.scrollWidth')<=width,('Page overflow',name,width)
            p.locator('header a').first.click()
            p.wait_for_selector('.grid a')
        except Exception as exc:
            problems.append(name+': '+str(exc)[:400])
    p.goto(site+'audio-to-video/')
    p.get_by_text('Check browser export without choosing a personal file',exact=True).wait_for()
    assert p.inner_text('#pname')=='Audio to Video'
    # Drop generated files on the public controls. No recording hardware needed.
    p.wait_for_selector('.av-drop')
    def drop(which,kind):
        p.locator('.av-drop').nth(which).evaluate("""(zone,kind)=>{
            const transfer = new DataTransfer();
            const contents = kind==='image/png'
                ? Uint8Array.from(atob(document.querySelector('canvas').toDataURL().split(',')[1]),c=>c.charCodeAt(0))
                : kind==='audio/wav' ? DarbyAVCore.testWav(1) : 'test';
            const name = kind==='image/png'?'cover.png':kind==='audio/wav'?'clip.wav':'wrong.txt';
            transfer.items.add(new File([contents],name,{type:kind}));
            for(const type of ['dragover','drop']){
                const e=new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:transfer});
                if(zone.dispatchEvent(e))throw Error('Default navigation was not prevented');
            }
        }""",kind)
    drop(0,'text/plain')
    p.get_by_text('Choose an audio file such as',exact=False).wait_for()
    drop(0,'audio/wav')
    p.get_by_text('clip.wav',exact=False).wait_for()
    assert p.locator('audio').is_visible()
    drop(1,'image/png')
    p.get_by_text('cover.png',exact=True).wait_for()
    assert not p.locator('.av-check input').last.is_checked()
    p.get_by_text('Use a solid background',exact=True).click()
    assert not p.get_by_text('cover.png',exact=True).count()
    print('Audio and artwork drop targets passed')
    p.click('header a[href="#home"]')
    p.locator('#home').wait_for()
    p.locator('a[href="#mic-check"]').first.click()
    p.locator('#page #tool > *').first.wait_for()
    assert p.inner_text('#pname')=='Mic Check'
    browser.close()
    server.shutdown()
if problems:
    raise SystemExit('\n'.join(problems))
print(f'All {size_expected} routes opened. Search, navigation and extension archive passed. No external requests.')
