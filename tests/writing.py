"""Run offline browser checks for writing and classroom tools with invented inputs."""
import json
import os
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

INDEX = (Path(__file__).resolve().parents[1] / 'public' / 'workshop.html').as_uri()
EXAMPLES = {
    'reply-helper': ('Draft my reply', 'Would I be leading the discussion or taking notes?'),
    'lesson-handout': ('Make handout', 'Write the letter'),
    'a-week-of-posts': ('Plan my posts', 'beginner pottery classes'),
    'parent-note': ('Make a family note', 'Ms. Rivera'),
    'feedback-helper': ('Expand feedback', 'Reader B'),
    'review-replies': ('Draft public reply', 'a fitting'),
    'day-off-switch': ('Prepare my sign-off', '2027-02-12 through 2027-02-14'),
    'story-starter': ('Arrange the story', 'Interview questions'),
    'show-notes': ('Format show notes', '14:25 Drying and firing'),
    'class-and-meeting-notes': ('Organize my notes', 'Follow-up by owner'),
    'escape-plan': ('Build my instructions', 'Return the draft'),
    'post-everywhere': ('Prepare three drafts', 'Saturday print workshop'),
    'let-it-go': ('Sort my list', 'Mend the tote bag'),
    'voicemail-list': ('Make callback queue', 'Print shop'),
    'script-desk': ('Make scene list', '2. EXT. MARKET - DAY'),
    'write-like-me': ('Build my style guide', 'Median sentence length'),
}


def check_sample(page, slug):
    action, expected = EXAMPLES[slug]
    editor = page.get_by_label('Editable result', exact=True)
    generate = page.get_by_role('button', name=action, exact=True)

    def fail(message):
        generate.click()
        expect(page.locator('#workspace .status.bad')).to_contain_text(message)

    def rebuild():
        generate.click()
        expect(page.locator('#workspace .bad')).to_have_count(0)
        return editor.input_value()

    page.goto(INDEX + '#' + slug)
    page.get_by_role('button', name='Try example', exact=True).click()
    ids = page.locator('[id]').evaluate_all('(list) => list.map(el => el.id)')
    assert len(ids) == len(set(ids)), ('Duplicate element id', slug)
    text = rebuild()
    assert expected in text, (slug, text)
    assert 'undefined' not in text and '[object ' not in text
    for width in (320, 390, 1280):
        page.set_viewport_size({'width': width, 'height': 820})
        assert page.evaluate('document.documentElement.scrollWidth') <= width, (slug, width)
    editor.fill(text + '\nPlain text edit')
    with page.expect_download() as event:
        page.get_by_role('button', name='Save text', exact=True).click()
    expected_file = 'scene-list.txt' if slug == 'script-desk' else slug + '.txt'
    assert event.value.suggested_filename == expected_file
    assert Path(event.value.path()).read_text(encoding='utf-8') == text + '\nPlain text edit'

    if slug == 'reply-helper':
        page.fill('#nextLine', '')
        fail('question')
        page.select_option('#decision', 'no')
        page.fill('#toName', '<script>test</script>')
        assert '<script>test</script>' in rebuild()
        assert not page.locator('#output script').count()
    elif slug == 'lesson-handout':
        answers = dict(re.findall(r'^([A-H])\. (.+)$', text, re.M))
        assert len(answers) == 4 and 'Teacher answer key' not in text
        page.select_option('#edition', 'key')
        teacher = rebuild()
        terms = re.findall(r'^\d+\. (.+)  \(([A-H])\)\n(.+)$', teacher, re.M)
        assert len(terms) == len(answers)
        for word, letter, meaning in terms:
            assert answers[letter] == meaning and word in text
        page.fill('#pairs', 'Tale | A story\ntale | A narrative')
        fail('different name')
        page.fill('#pairs', 'A | Story\nB | story')
        fail('different meaning')
    elif slug == 'a-week-of-posts':
        page.select_option('#visuals', 'none')
        for control in ('#detail', '#tip', '#invitation'):
            page.fill(control, '')
        minimal = rebuild()
        assert len(minimal.split('\n\n')) == 7 and 'Photo ideas' not in minimal
        assert len(set(minimal.splitlines()[1::3])) == 7
    elif slug == 'parent-note':
        page.select_option('#purpose', 'support')
        page.fill('#question', '')
        assert 'What has worked well at home?' in rebuild()
    elif slug == 'feedback-helper':
        page.fill('#onlyLearner', 'reader A')
        one = rebuild()
        assert 'Reader B' not in one and 'Your ending' not in one and '8/10' in one
        page.fill('#learners', 'Reader A | Good | X')
        fail('row 1')
        page.fill('#learners', 'Reader A | Good | D\nreader a | Good | Q')
        fail('distinct alias')
    elif slug == 'review-replies':
        page.select_option('#sentiment', 'positive')
        assert 'kind words' in rebuild()
        page.select_option('#sentiment', 'concern')
        assert 'our attention' in rebuild()
    elif slug == 'day-off-switch':
        page.fill('#awayBack', '2027-02-12')
        fail('return date')
        page.fill('#awayStart', '2028-02-28')
        page.fill('#awayBack', '2028-03-01')
        assert 'through 2028-02-29' in rebuild()
    elif slug == 'story-starter':
        assert text.index('1948-05-03') < text.index('1962') < text.index('Date unknown')
        assert 'Club minutes' in text and 'Recollection' in text and 'gap' in text
        page.fill('#events', '1910-02-29 | record | Lived here | Map')
        fail('date')
        page.fill('#events', '? | fact | Example | Map')
        fail('record or memory')
    elif slug == 'show-notes':
        for markers, error in [
            ('00:60 Intro', 'chapter 1'), ('01:00 Intro', '00:00'),
            ('00:00 Test\n00:00 Again', 'after'), ('00:00 Intro\n18:40 End', 'before'),
        ]:
            page.fill('#chapters', markers)
            fail(error)
        page.fill('#runtime', '1:01:00')
        page.fill('#chapters', '0:00 Intro\n60:00 Credits')
        assert '01:00:00 Credits' in rebuild()
    elif slug == 'class-and-meeting-notes':
        assert text.index('Collect the bookmarks') < text.index('Find two short stories')
        page.select_option('#audience', 'tasks')
        assert 'seating arrangements' not in rebuild()
        page.fill('#followUps', 'Rae | Review')
        fail('task row')
    elif slug == 'escape-plan':
        assert 'Stop before sending' in text
        page.select_option('#handoff', 'manual')
        assert '[ ] Group titles' in rebuild()
    elif slug == 'post-everywhere':
        assert 'Email' in text and 'Caption' in text
        page.fill('#moreInfo', 'javascript:void(0)')
        fail('public https://')
        page.fill('#moreInfo', '')
        page.fill('#shortLimit', '40')
        fail('Shorten it')
    elif slug == 'let-it-go':
        assert 'flyers' not in text
        page.select_option('#scope','help')
        filtered = rebuild()
        assert 'chairs' in filtered and 'books' not in filtered
        page.fill('#thoughts', 'obsolete | Test')
        fail('Check item')
    elif slug == 'voicemail-list':
        assert text.index('Print shop') < text.index('Studio') < text.index('Book club')
        page.select_option('#queueDetails','minimal')
        assert 'Check paper stock' not in rebuild()
        page.fill('#slips', 'Studio | slow | Supplies | Call')
        fail('first, today or later')
    elif slug == 'script-desk':
        original = b'\xef\xbb\xbfINT. HALL - DAY\r\n\r\nA clock rings.\r\n\r\n.MARKET\r\n'
        def load(data):
            page.set_input_files('#scriptFile', {'name':'source.fountain', 'mimeType':'text/plain', 'buffer':data})
            page.get_by_role('button', name='Open selected file').click()

        def export():
            with page.expect_download() as saved:
                page.get_by_role('button', name='Save Fountain').click()
            assert saved.value.suggested_filename == 'script.fountain'
            return Path(saved.value.path()).read_bytes()

        load(original)
        expect(page.locator('#workspace [role=status]')).to_contain_text('Opened the file')
        assert export() == original
        page.select_option('#sceneJump','1')
        selected = page.locator('#screenplay').evaluate('el => el.value.slice(el.selectionStart, el.selectionEnd)')
        assert selected == '.MARKET'
        load(b'\xff')
        expect(page.locator('#workspace .bad')).to_contain_text('UTF-8')
        assert export() == original
        page.fill('#screenplay','INT. GALLERY - NIGHT\n\nA light flickers.')
        assert export() == b'INT. GALLERY - NIGHT\n\nA light flickers.'
    elif slug == 'write-like-me':
        assert 'pressed violet' not in text and '4 sentences' in text
        page.fill('#prose', 'A tiny sample.')
        fail('25 words')
    print(slug, 'passed', flush=True)


def main():
    if not __debug__:
        raise SystemExit('Run with Python assertions enabled.')
    errors = []

    def offline(route):
        if route.request.url.startswith(('file:', 'blob:', 'data:')):
            route.continue_()
        else:
            errors.append('External request')
            route.abort()

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
        page = browser.new_page()
        page.set_default_timeout(6000)
        page.route('**/*', offline)
        page.on('pageerror', lambda error: errors.append(str(error)))
        for slug in EXAMPLES:
            check_sample(page, slug)
        # A downloaded project preserves an edited draft separately from its inputs.
        page.get_by_role('button', name='Try example', exact=True).click()
        page.get_by_role('button', name='Build my style guide', exact=True).click()
        page.locator('#output textarea').fill('My edited version')
        page.get_by_role('link', name='My project', exact=True).click()
        with page.expect_download() as saved:
            page.click('#save-project')
        original = Path(saved.value.path()).read_bytes()
        model = json.loads(original)
        assert model['tool'] == 'write-like-me' and model['draft'] == 'My edited version'
        page.reload()
        page.set_input_files('#open-project', {'name':'copy.json', 'mimeType':'application/json', 'buffer':original})
        expect(page.locator('#project-status')).to_contain_text('opened')
        expect(page.locator('#prose')).to_have_value(model['fields']['prose'])
        expect(page.locator('#output textarea')).to_have_value(model['draft'])
        browser.close()
    assert not errors, errors
    print('Writing tests passed. No external traffic.')


if __name__ == '__main__':
    main()
