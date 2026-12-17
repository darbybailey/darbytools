"""Offline workflows for files, reading, flash cards and editable projects."""
import hashlib
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

SITE = (Path(__file__).resolve().parents[1] / 'public/workshop.html').as_uri()


def upload(name, data, kind='application/json'):
    return {'name': name, 'mimeType': kind, 'buffer': data}


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
    p = browser.new_page(viewport={'width': 320, 'height': 740})
    p.set_default_timeout(8000)
    errors = []
    p.on('pageerror', lambda error: errors.append(str(error)))
    p.on('request', lambda request: errors.append(request.url) if not request.url.startswith(('file:', 'blob:', 'data:')) else None)
    p.add_init_script("""
      const offline={localService:true,name:'Offline',voiceURI:'offline',lang:'en-US'};
      const online={localService:false,name:'Online',voiceURI:'online',lang:'en-US'};
      window.spoken = [];
      Object.defineProperty(window,'speechSynthesis',{value:{
        getVoices:()=>[online,offline],cancel:()=>{window.last=null;},
        speak:r=>{window.spoken.push([r.voice.voiceURI,r.text,r.rate]);window.last=r;}
      }});
      Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class {constructor(text){this.text=text;}}});
    """)

    def visit(slug):
        p.goto(SITE + '#' + slug)
        p.wait_for_selector('#workspace > *')

    def click(label):
        p.get_by_role('button', name=label, exact=True).click()

    def save(label):
        with p.expect_download() as d:
            click(label)
        return Path(d.value.path()).read_bytes()

    def fit():
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')

    visit('paperwork-reader')
    click('Try example')
    click('Find details')
    result = p.get_by_label('Editable result')
    original = result.input_value()
    assert 'Line 3 · Materials cost $18.50' in original and 'Line 5 · Meet' in original
    result.fill(original + '\n<draft> keep these edits')
    p.fill('#words', 'gloves')
    expect(p.locator('[data-draft-hint]')).to_contain_text('Inputs changed')
    expected = result.input_value()
    assert save('Save text').decode() == expected
    p.click('#draft-link')
    project = json.loads(save('Save project'))
    assert project['draft'] == expected
    p.fill('#letter', 'Replacement')
    for data in (b'{', json.dumps(dict(project, tool='study-cards')).encode(),
                 json.dumps(dict(project, fields={'letter': 'bad', 'words': [1]})).encode(),
                 json.dumps(dict(project, fields={'letter': 'bad', '__proto__': {}})).encode(),
                 json.dumps(dict(project, fields={'letter': 'bad', 'words': 'x'*201})).encode()):
        p.set_input_files('#open-project', upload('bad.json', data))
        expect(p.locator('#project-status.bad')).to_be_visible()
        assert p.input_value('#letter') == 'Replacement' and result.input_value() == expected
        p.evaluate("document.getElementById('project-status').classList.remove('bad')")
    p.set_input_files('#open-project', upload('notes.json', json.dumps(project).encode()))
    expect(p.locator('#project-status')).to_contain_text('Project opened')
    assert p.input_value('#letter') == project['fields']['letter']
    assert result.input_value() == expected and not p.locator('draft').count()
    fit()

    visit('memory-keeper')
    p.set_input_files('#archive', [upload(n, b'same' if n != 'c' else b'other') for n in ('a','b','c')])
    click('Check for duplicates')
    expect(p.locator('.metric')).to_have_text('1 duplicate group')
    p.fill('#filter','b')
    assert p.locator('#workspace details').count() == 1
    inventory = json.loads(save('Save full inventory'))['files']
    assert len(inventory) == 3 and inventory[1]['sha256'] == hashlib.sha256(b'same').hexdigest()
    assert inventory[0]['sha256'] != inventory[2]['sha256']
    p.click('#draft-link')
    assert json.loads(save('Save project'))['fields'] == {'filter': 'b'}
    fit()

    visit('photo-sorter')
    click('Try example')
    expect(p.locator('.photo')).to_have_count(3)
    expect(p.locator('.photo').first).to_contain_text('Dusk.png')
    p.fill('#match','D')
    click('Select all matches')
    p.select_option('#order','name')
    photos = json.loads(save('Save chosen list'))
    assert [f['name'] for f in photos] == ['Dawn.png', 'Dusk.png']
    assert all(set(f) == {'name', 'modified', 'bytes'} for f in photos)
    fit()
    p.set_input_files('#photos', upload('wrong.svg', b'<svg/>','image/svg+xml'))
    expect(p.locator('#workspace .bad')).to_contain_text('supported pictures')
    assert not p.locator('.photo').count()

    visit('read-it-aloud')
    p.fill('#passage','First. Second! Third?')
    click('Prepare reader')
    assert p.locator('#voice option').all_inner_texts() == ['Offline · en-US']
    p.select_option('#rate','1.75')
    click('Read from here')
    p.evaluate('window.last.onend()')
    assert p.evaluate('window.spoken') == [['offline','First.',1.75],['offline','Second!',1.75]]
    click('Stop voice')
    assert not p.evaluate('window.last')
    click('Next')
    expect(p.locator('.reader')).to_have_text('Third?')
    fit()

    visit('kids-read-along')
    p.fill('#reading','Yellow <b> kite')
    click('Make a reading page')
    click('<b>')
    assert p.evaluate('window.spoken') == [['offline','<b>',0.85]]
    assert not p.locator('.word-page b').count()
    fit()
    p.fill('#reading','a '*161)
    click('Make a reading page')
    expect(p.locator('.bad')).to_contain_text('160 words')

    visit('study-cards')
    p.fill('#pairs','Q | A\nQ2 | A2')
    click('Start practice')
    click('Show answer')
    click('Practice again')
    click('Show answer')
    click('I knew it')
    click('Repeat missed cards')
    expect(p.locator('.reader').first).to_have_text('Q')
    click('Show answer')
    click('I knew it')
    expect(p.locator('.reader').first).to_have_text('1 of 1 recalled.')
    assert save('Save card list') == b'Q | A\nQ2 | A2'
    fit()

    visit('reading-pacer')
    p.fill('#source','one two three four five')
    p.fill('#chunk','2')
    p.fill('#wpm','600')
    click('Prepare text')
    click('Next')
    expect(p.locator('.reader')).to_have_text('three four')
    click('Back')
    click('Play')
    expect(p.locator('.reader')).to_have_text('five')
    click('Restart')
    expect(p.locator('.reader')).to_have_text('one two')
    p.click('#draft-link')
    data = json.loads(save('Save project'))
    data['fields']['chunk'] = '900'
    p.set_input_files('#open-project',upload('bad.json',json.dumps(data).encode()))
    expect(p.locator('#project-status.bad')).to_contain_text('chunk')
    assert p.input_value('#chunk') == '2'
    fit()
    browser.close()
    assert not errors, errors
    print('All seven file and learning workflows passed, including local voice selection and draft recovery.')
