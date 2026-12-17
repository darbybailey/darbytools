"""Run deterministic creator tests on a disposable copy. Requires Node and Python."""
from pathlib import Path
import json
import shutil
import subprocess
import tempfile
root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as work:
    folder = Path(work) / 'creators'
    shutil.copytree(root/'public/creators',folder)
    shutil.copytree(root/'tests/creator',folder/'tests')
    files = sorted((folder/'tests').glob('*.cjs'))
    if len(files)!=7:
        raise SystemExit('Expected seven creator suites.')
    n = 0
    for case in files:
        run = subprocess.run(['node',str(case)],cwd=folder,capture_output=True,text=True,timeout=90)
        if run.returncode:
            raise SystemExit(case.name+' failed\n'+run.stderr+run.stdout)
        report=json.loads(run.stdout)
        if report['failed'] or not report['passed']:
            raise SystemExit(case.name+' failed')
        print(case.name,report['passed'],'passed')
        n+=report['passed']
    print(n,'creator checks passed')
