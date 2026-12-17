"""Offline Kokeshi browser tests. Synthetic declarations only. No agent required."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1] / 'public'
outside = []
errors = []


def block_outside(route):
    if route.request.url.startswith(('file:', 'data:', 'blob:')):
        return route.continue_()
    outside.append(route.request.url)
    route.abort()


with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None)
    p = b.new_page(viewport={'width': 390, 'height': 860})
    p.set_default_timeout(8000)
    p.route('**/*', block_outside)
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.add_init_script("window.print=()=>{window.outputCopy=document.getElementById('print-draft').textContent;}")

    def button(name):
        return p.get_by_role('button',name=name,exact=True)

    def click(name):
        button(name).click()

    def upload(selector, content):
        p.set_input_files(selector, {'name':'synthetic.json','mimeType':'application/json','buffer':content})

    def save(name):
        with p.expect_download() as event:
            click(name)
        return Path(event.value.path()).read_bytes()

    def check_width():
        for width in (320,390,1280):
            p.set_viewport_size({'width':width,'height':860})
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')

    manifest = json.loads((root/'tools.json').read_text())['tools']
    card = next(item for item in manifest if item['id']=='kokeshi')
    assert card['project']=='darby-tools/1' and card['href']=='workshop.html#kokeshi'
    p.goto((root/'index.html').as_uri())
    p.select_option('#category','Privacy')
    p.fill('#query','beanstalk')
    p.locator('.card:visible').filter(has_text='Kokeshi').click()
    expect(p.locator('#tool-heading')).to_have_text('Kokeshi')
    expect(p.locator('#workspace select')).to_have_count(16)
    expect(button('Save review')).to_be_disabled()
    expect(button('Copy current to proposed')).to_be_disabled()
    check_width()
    click('Try example')
    expect(p.locator('#k-summary')).to_contain_text('6 broader')
    expect(p.locator('#k-findings article')).to_have_count(9)
    click('Show findings')
    expect(p.locator('#k-findings').locator('..')).to_be_focused()
    check_width()
    demo = json.loads(save('Save review'))
    assert demo['format']=='kokeshi-review/1' and demo['example'] is True
    assert demo['decision']=='escalation' and demo['increases']==6 and demo['decreases']==0
    assert len(demo['changes'])==8 and sum(x['severity']=='high' for x in demo['findings'])==4
    click('Print review')
    assert 'Sensitive data and outbound access' in p.evaluate('window.outputCopy')
    assert not p.locator('#print-draft').count()
    p.locator('#workspace details > summary').click()
    before, after = save('Save current profile'), save('Save proposed profile')
    assert json.loads(before)['messages']=='draft' and json.loads(after)['messages']=='send'
    p.click('#draft-link')
    project = save('Save project')
    data = json.loads(project)
    assert data['tool']=='kokeshi' and data['draft'] is None
    assert data['fields']['k-example'] and all('open' not in key for key in data['fields'])
    click('Clear both')
    expect(button('Save review')).to_be_disabled()
    upload('#open-project',project)
    expect(p.locator('#project-status')).to_contain_text('Project opened')
    assert json.loads(save('Save review')) == demo

    click('Copy current to proposed')
    assert json.loads(save('Save review'))['decision']=='unchanged'
    p.select_option('#k-proposed-files','none')
    reduced = json.loads(save('Save review'))
    assert reduced['decision']=='reduced' and not reduced['example']
    p.select_option('#k-proposed-messages','send')
    mixed = json.loads(save('Save review'))
    assert mixed['decision']=='escalation' and mixed['increases']==mixed['decreases']==1
    p.select_option('#k-proposed-network','')
    expect(button('Save review')).to_be_disabled()
    expect(p.locator('#k-findings article')).to_have_count(0)
    upload('#k-open-current',after)
    expect(p.locator('#workspace details [role=status]')).to_have_text('Opened the current profile.')
    click('Copy current to proposed')
    report = json.loads(save('Save review'))
    assert report['decision']=='review' and all(not f['added'] for f in report['findings'])

    notice = p.locator('#workspace details [role=status]')
    bad_inputs = [
        (b'{"SYNTHETIC_MARKER":"<img>"}','Unexpected field'),
        (b'{"f\\u0069les":"read",'+before[1:],'more than once'),
        (b'{}','Incomplete profile'),
        (b'\xff','valid UTF-8'),
        (before.ljust(8193,b' '),'8 KiB'),
    ]
    for content, explanation in bad_inputs:
        upload('#k-open-proposed',content)
        expect(notice).to_contain_text(explanation)
        assert 'SYNTHETIC_MARKER' not in p.locator('body').inner_text()
        assert p.input_value('#k-proposed-messages')=='send'
    assert json.loads(save('Save review'))==report
    upload('#k-open-current',before.ljust(8192,b' '))
    expect(notice).to_have_text('Opened the current profile.')
    upload('#k-open-proposed',after)
    expect(notice).to_have_text('Opened the proposed profile.')
    assert json.loads(save('Save review')) == {**demo,'example':False}
    check_width()
    b.close()
    assert not outside and not errors,(outside,errors)
print('Kokeshi passed offline. Checked comparison, print, profiles, project, invalid input and 3 widths.')
