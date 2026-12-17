"""Check every workshop's saved defaults, including file exclusions and restoration.
Run on local synthetic inputs. No microphone, camera or external service is used.
"""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1] / 'public'
tools = [t for t in json.loads((root/'tools.json').read_text())['tools']
         if t['project'] == 'darby-tools/1']
errors = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
    page = browser.new_page(viewport={'width': 390, 'height': 800})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('request', lambda r: errors.append(r.url) if not r.url.startswith(('file:', 'blob:', 'data:')) else None)
    page.set_default_timeout(5000)
    for tool in tools:
        try:
            page.goto('about:blank')
            page.goto((root/'workshop.html').as_uri() + '#' + tool['id'])
            page.locator('#draft-link').click()
            expect(page.locator('#project summary')).to_be_visible()
            def save():
                with page.expect_download() as d:
                    page.locator('#save-project').click()
                return Path(d.value.path()).read_bytes()
            project = save()
            data = json.loads(project)
            assert data['tool'] == tool['id'] and data['format'] == tool['project']
            excluded = page.locator('#workspace :is([type="file"],[type="password"],[data-skip])').evaluate_all(
                'nodes => nodes.map(n=>n.id)')
            assert not set(data['fields']).intersection(excluded)
            page.set_input_files('#open-project', {'name':'project.json','mimeType':'application/json','buffer':project})
            expect(page.locator('#project-status')).to_contain_text('Project opened')
            assert data == json.loads(save()), "Restoring changed the saved defaults"
            print('Restored', tool['id'], flush=True)
        except Exception as e:
            errors.append(tool['id'] + ' ' + str(e)[:300] + ' ' + page.locator('#project-status').inner_text())
    browser.close()
if errors:
    raise SystemExit('\n'.join(errors))
print(len(tools), 'workshop projects passed.')
