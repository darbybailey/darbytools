from pathlib import Path
import hashlib, json, tempfile, os
from playwright.sync_api import expect, sync_playwright
root=Path(__file__).resolve().parent
with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM") or None)
    p=browser.new_page(viewport={'width':1360,'height':900})
    p.set_default_timeout(10000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('request',lambda req:errors.append(req.url) if not req.url.startswith(('file:','data:','blob:')) else None)
    p.goto((root.parent/'public/what-changed/index.html').as_uri())
    def result():
        p.wait_for_selector('#results')
        # Read the same totals a person sees, without evaluating page globals.
        return {name: int(p.locator(f'#filters [data-filter="{name}"] b').inner_text())
                for name in ('changed', 'new', 'missing', 'unchanged')}
    def export():
        with p.expect_download() as e:p.click('#download')
        return json.loads(Path(e.value.path()).read_text())
    def compare(before,after):
        p.fill('#text0',before)
        p.fill('#text1',after)
        p.click('#compare')
    def failure(msg):
        p.wait_for_selector('#error')
        assert msg in p.inner_text('#error'),p.inner_text('#error')
        assert p.is_hidden('#results')
    assert result()==dict(changed=2,new=1,missing=1,unchanged=1)
    for width in [1360,800,390,320]:
        p.set_viewport_size({'width':width,'height':900})
        assert p.evaluate('document.documentElement.scrollWidth')<=width
    p.click('[data-filter=missing]')
    assert p.locator('.row').count()==1
    p.click('[data-sample="1"]')
    assert result()['changed']==1
    p.click('[data-sample="2"]')
    assert result()['changed']==2
    for left,msg in [('ID,A\n x,2\nx,3','Duplicate ID'),('ID,A\n,1','Empty ID'),('ID,A\nx','Wrong field'),('ID,B\nx,1','same column'),('ID,ID\nx,1','unique'),('ID,A\nx,"hello','Unclosed'),('ID,A\nx,foo"','Quote inside'),('ID,A\nx,"a"x','Unexpected')]:
        compare(left,'ID,A\nx,1')
        failure(msg)
    p.click('#clear')
    assert p.input_value('#text0')==''
    a=b'\xef\xbb\xbfName,ID\r\n"Hi, ""a""\r\nbox",001\r\n'
    b=b'ID,Name\n001,<b>tag</b>\n'
    def upload(i,buf):
        p.set_input_files('#file'+str(i),{'name':'test.csv','mimeType':'text/csv','buffer':buf})
    upload(0,a)
    upload(1,b)
    expect(p.locator("#compare")).to_be_enabled()
    p.select_option('#key','ID')
    p.click('#compare')
    assert result()['changed']==1
    d=export()
    assert d['records'][0]['id']=='001'
    assert d['records'][0]['fields'][0]['before']=='Hi, "a"\nbox'
    assert not p.locator('#rows b').count()
    assert d['before']['sha256']==hashlib.sha256(a).hexdigest()
    assert d['after']['sha256']==hashlib.sha256(b).hexdigest()
    p.fill('#text1','Name,ID\nX,001')
    assert p.is_hidden('#results')
    p.click('#compare')
    assert export()['after']['sha256']==hashlib.sha256(b'Name,ID\nX,001').hexdigest()
    upload(0,b'ID,Name\n1,\xff')
    failure('UTF-8')
    upload(0,b'x'*1048577)
    failure('exceeds')
    upload(0,('ID\n'+'\n'.join(str(i) for i in range(3001))).encode())
    p.fill('#text1','ID')
    p.click('#compare')
    failure('3,000 rows')
    compare('ID\n'+'\n'.join(str(i) for i in range(24)),'ID')
    assert result()['missing']==24
    p.click('#next')
    assert p.inner_text('#page')=='13–24 of 24'
    p.click('#prev')
    compare('ID','ID')
    assert sum(result().values())==0
    assert not errors,errors
    browser.close()
print('Comparison checks passed')
