"""Local project round trips for the everyday tools. Use only synthetic fixtures."""
import json
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

url = (Path(__file__).resolve().parents[1] / 'public/everyday/index.html').as_uri()
errors = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
    p = browser.new_page(viewport={'width':390, 'height':900}, accept_downloads=True)
    p.set_default_timeout(12000)

    def restrict(route):
        if route.request.url.startswith(('file:', 'blob:', 'data:')):
            route.continue_()
        else:
            errors.append('Outside request')
            route.abort()

    p.route('**/*', restrict)
    p.on('pageerror', lambda exc: errors.append(str(exc)))
    p.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)

    def start(slug):
        p.goto('about:blank')
        p.goto(url + '#' + slug)
        p.locator('#project summary').click()
        expect(p.locator('#project-scope')).not_to_be_empty()

    def click(text):
        p.get_by_role('button', name=text, exact=True).click()

    def save():
        with p.expect_download() as event:
            p.click('#save-project')
        return json.loads(Path(event.value.path()).read_bytes())

    def load(project, valid=True):
        payload = project if isinstance(project, bytes) else json.dumps(project).encode()
        p.set_input_files('#open-project', {'name':'task.json', 'mimeType':'application/json', 'buffer':payload})
        if valid:
            expect(p.locator('#project-status')).to_contain_text('Project opened.')
        else:
            expect(p.locator('#project-status.bad')).to_be_visible()

    def reopen(project):
        start(project['tool'])
        load(project)
        assert save() == project
        for width in [320, 390, 1280]:
            p.set_viewport_size({'width':width, 'height':900})
            assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')

    draft = p.locator('#result textarea')
    start('phone-call-helper')
    click('Use an example')
    click('Write my script')
    draft.fill('<b>Two lines.</b>\nKeep the words exactly.')
    phone = save()
    reopen(phone)
    assert draft.input_value() == phone['draft'] and not p.locator('#result b').count()
    p.fill('#f-who', 'Uncommitted edit')
    for bad in [b'{', b'\xff', {**phone,'format':'wrong'}, {**phone,'extra':True},
                {**phone,'fields':{**phone['fields'],'who':'line\nbreak'}},
                {**phone,'draft':{}}, {**phone,'fields':{'__proto__':{}}}]:
        load(bad, False)
        assert p.input_value('#f-who') == 'Uncommitted edit'
        assert draft.input_value() == phone['draft']
    print('Call script and non-destructive invalid file handling passed')

    start('volunteer-schedule')
    click('Use an example')
    click('Make the schedule')
    draft.fill('Edited assignments')
    volunteer = save()
    reopen(volunteer)
    load(phone,False)
    load({**volunteer, 'fields':{**volunteer['fields'],'per':'-1'}},False)
    load({**volunteer, 'fields':{**volunteer['fields'],'start':'2026-02-30'}},False)
    load({**volunteer, 'fields':{**volunteer['fields'],'every':'9'}},False)
    assert volunteer == save()
    click('Make the schedule')
    assert 'Greeters'.upper() in draft.input_value()
    print('Volunteer list, dates, settings, edits and invalid values passed')

    start('bulletin-maker')
    click('Use an example')
    click('Add an announcement')
    p.locator('.row').last.locator('input').first.fill('Morning walk')
    p.locator('.row').last.locator('textarea').fill('Meet outside.\nBring water.')
    click('Make the bulletin')
    draft.fill('Edited print')
    click('Show the read-aloud version')
    draft.fill('Edited spoken')
    bulletin = save()
    assert draft.input_value() == 'Edited spoken'
    reopen(bulletin)
    assert draft.input_value() == 'Edited spoken'
    click('Show the printed version')
    assert draft.input_value() == 'Edited print'
    again = save()
    reopen(again)
    click('Show the read-aloud version')
    assert draft.input_value() == 'Edited spoken'
    click('Make the bulletin')
    assert 'Morning walk' in draft.input_value() and 'Bring water.' in draft.input_value()
    print('Announcement rows and both independently edited bulletin drafts passed')

    start('this-weeks-food')
    click('Add a meal')
    for i in range(6):
        row = p.locator('.row').nth(i)
        row.locator('input').first.fill('Meal ' + str(i))
        row.locator('input').last.fill('Beans')
    click('Plan this week')
    click('Keep in this tab')
    draft.fill('Checked items')
    food = save()
    assert food['rotation'] == 5
    reopen(food)
    assert draft.input_value() == 'Checked items'
    load({**food, 'rows':food['rows'] * 18},False)
    assert food == save()
    click('Plan this week')
    assert 'Monday: Meal 5' in draft.input_value()
    load({**food,'rows':[], 'rotation':None, 'draft':None})
    assert not p.locator('.row').count()
    click('Add a meal')
    assert p.locator('.row').count() == 1
    print('Meal rows, edits and saved rotation passed')

    start('ask-my-files')
    p.set_input_files('#files',{'name':'private.txt','mimeType':'text/plain','buffer':b'library tree confidential'})
    expect(p.locator('#root')).to_contain_text('1 passage')
    p.fill('#q','library')
    click('Find it')
    expect(p.locator('.sheet')).to_contain_text('confidential')
    query = save()
    assert query['fields'] == {'q':'library'}
    assert 'confidential' not in str(query) and 'private.txt' not in str(query)
    load(query)
    click('Find it')
    expect(p.locator('#root')).to_contain_text('Choose at least one file')
    reopen(query)
    print('Search query only, with all file references and contents excluded')

    start('trim-silence')
    p.fill('#f-minimum','2.5')
    p.fill('#f-keep','0.75')
    p.set_input_files('#recording',{'name':'clip.wav','mimeType':'audio/wav','buffer':b'file contents omitted'})
    trim = save()
    assert trim['fields'] == {'minimum':'2.5','keep':'0.75'}
    assert 'clip.wav' not in str(trim) and 'file contents' not in str(trim)
    load(trim)
    assert not p.input_value('#recording')
    reopen(trim)
    load({**trim, 'fields':{'minimum':'0.3','keep':'0.7'}},False)
    assert save() == trim
    print('Trim settings only, no recording or generated audio')
    assert not errors, errors
    browser.close()
