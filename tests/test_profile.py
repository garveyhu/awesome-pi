import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('profile_install', ROOT/'scripts/profile.py')
profile = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(profile)


class ProfileTests(unittest.TestCase):
    def test_lock_and_modules(self):
        lock = json.loads((profile.PROFILE/'package-lock.json').read_text())['packages']
        deps = json.loads((profile.PROFILE/'package.json').read_text())['dependencies']
        self.assertEqual(lock['']['dependencies'],deps)
        for name in (*profile.PACKAGES, 'pi-image-paste','@earendil-works/pi-coding-agent'):
            self.assertEqual(deps[name],lock['node_modules/'+name]['version'])
        for name in profile.MODULES:
            self.assertTrue((ROOT/'extensions'/name/'index.ts').is_file())
        self.assertNotIn('defaultProvider',json.loads((profile.PROFILE/'settings.json').read_text()))

    def test_upgrade_preserves_user_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            agent,current=Path(tmp)/'agent',Path(tmp)/'current'
            profile.seed(agent,current)
            settings=json.loads((agent/'settings.json').read_text())
            self.assertTrue(all(Path(p).is_relative_to(current) for p in settings['packages']+settings['extensions']))
            for name in ('auth.json','settings.json','keybindings.json','subagents.json'):
                (agent/name).write_text('user-owned')
            profile.seed(agent,current)
            for name in ('auth.json','settings.json','keybindings.json','subagents.json'):
                self.assertEqual((agent/name).read_text(),'user-owned')
