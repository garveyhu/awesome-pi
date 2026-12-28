import importlib.util
import json
import unittest
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location("pictl", ROOT / "scripts/pictl.py")
pictl = importlib.util.module_from_spec(SPEC)
assert SPEC.loader
SPEC.loader.exec_module(pictl)
if not pictl.REGISTRY.is_file():
    pictl.REGISTRY = ROOT / "registry.example.yaml"


class RegistryTests(unittest.TestCase):
    def setUp(self):
        self.registry = pictl.load_registry()

    def test_overlay_allows_only_the_declared_module_from_the_cli_checkout(self):
        with tempfile.TemporaryDirectory() as tmp:
            overlay = Path(tmp)
            relative = 'extensions/ui/terminal-ux'
            link = overlay/relative
            link.parent.mkdir(parents=True)
            link.symlink_to(ROOT/relative)
            original = pictl.ROOT
            self.addCleanup(setattr, pictl, 'ROOT', original)
            pictl.ROOT = overlay
            self.assertEqual(pictl.source_path({'path':relative,'upstream':True}), ROOT/relative)
            with self.assertRaises(ValueError):
                pictl.source_path({'path':relative})
            link.unlink()
            link.symlink_to(ROOT/'extensions/context/workspace-context')
            with self.assertRaises(ValueError):
                pictl.source_path({'path':relative,'upstream':True})
            with self.assertRaises(ValueError):
                pictl.source_path({'path':'../outside','upstream':True})

    def test_registry_is_valid(self):
        self.assertEqual([], pictl.validate_sources(self.registry))

    def test_kind_roots_are_separate(self):
        for item in self.registry["items"].values():
            path = str(item["path"])
            prefix = "extensions/" if item["kind"] == "extension" else "packages/"
            self.assertTrue(path.startswith(prefix), path)

    def test_personal_selection_is_a_subset_of_shared_catalog(self):
        items = self.registry["items"]
        self.assertTrue(pictl.target_names("package", self.registry) <= set(items))
        self.assertTrue(pictl.target_names("extension", self.registry) <= set(items))
        self.assertIn("codex-image-gen", items)

    def test_public_example_is_valid_and_selects_nothing(self):
        original = pictl.REGISTRY
        try:
            pictl.REGISTRY = ROOT / "registry.example.yaml"
            public = pictl.load_registry()
        finally:
            pictl.REGISTRY = original
        self.assertEqual([], pictl.validate_sources(public))
        self.assertEqual(set(), pictl.target_names("extension", public))
        self.assertEqual(set(), pictl.target_names("package", public))
        self.assertEqual([], pictl.community_sources(public))

    def test_personal_registry_is_gitignored(self):
        ignore = (ROOT / ".gitignore").read_text()
        self.assertIn("registry.yaml", ignore.splitlines())

    def test_community_packages_are_exact_and_reproducible(self):
        sources = [str(item["source"]) for item in self.registry["community_packages"].values()]
        self.assertEqual(len(sources), len(set(sources)))
        self.assertTrue({'claude-subagents','claude-code-ui','usage','intercom','background-tasks','web-access'} <= set(self.registry['community_packages']))
        for source in sources:
            spec = pictl.npm_spec(source)
            self.assertIsNotNone(spec)
            self.assertTrue(spec[1], source)

    def test_public_modules_are_portable(self):
        public_paths = [pictl.source_path(item) for item in self.registry["items"].values() if item.get("publish") is True]
        for module in public_paths:
            if (module / "package.json").exists():
                manifest = json.loads((module / "package.json").read_text())
                self.assertIn("pi", manifest)
            for path in module.rglob("*"):
                if path.is_file() and path.suffix in {".ts", ".js", ".sh", ".md", ".json"}:
                    text = path.read_text(errors="ignore")
                    self.assertNotRegex(text, r"/Users/[^/\s]+", str(path))


if __name__ == "__main__":
    unittest.main()
