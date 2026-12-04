import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_cards as bc  # noqa: E402


def make_source(root, files):
    for rel in files:
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"fake-image")
    return root


# A fake resizer: records what it was asked to do and writes a stand-in file.
def fake_resize(calls):
    def resize(src, dst, size):
        calls.append((src.name, dst.name, size))
        dst.write_bytes(b"jpeg:" + src.name.encode())
    return resize


class ScanTest(unittest.TestCase):
    def test_scan_reads_the_three_rarity_folders_and_ignores_the_rest(self):
        with tempfile.TemporaryDirectory() as d:
            src = make_source(Path(d), [
                "传说/孙悟空.png", "稀有/唐僧.PNG", "普通/哪吒.jpg", "普通/土地公.jpeg",
                "普通/.DS_Store", "普通/说明.txt", "别的/路人.png",
            ])
            found = bc.scan(src)
            self.assertEqual(
                sorted((c["rarity"], c["name"]) for c in found),
                [("common", "哪吒"), ("common", "土地公"), ("legendary", "孙悟空"), ("rare", "唐僧")],
            )

    def test_scan_rejects_a_source_without_any_rarity_folder(self):
        with tempfile.TemporaryDirectory() as d:
            make_source(Path(d), ["图片/x.png"])
            with self.assertRaises(SystemExit):
                bc.scan(Path(d))


class BuildTest(unittest.TestCase):
    def test_build_writes_images_and_a_manifest(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            src = make_source(d / "src", ["传说/孙悟空.png", "普通/哪吒.png"])
            out = d / "out"
            calls = []
            cards = bc.build(src, out, resize=fake_resize(calls))

            self.assertEqual([c["id"] for c in cards], ["legendary/孙悟空", "common/哪吒"])
            self.assertEqual(cards[0], {
                "id": "legendary/孙悟空", "name": "孙悟空", "rarity": "legendary",
                "img": "cards/legendary/孙悟空.jpg",
            })
            self.assertTrue((out / "legendary/孙悟空.jpg").exists())
            self.assertTrue((out / "common/哪吒.jpg").exists())
            self.assertEqual([c[2] for c in calls], [bc.SIZE, bc.SIZE])

            manifest = json.loads((out / "manifest.json").read_text())
            self.assertEqual(manifest["version"], 1)
            self.assertEqual(len(manifest["cards"]), 2)

    def test_rebuild_drops_images_that_left_the_source(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            src = make_source(d / "src", ["普通/哪吒.png", "普通/旧的.png"])
            out = d / "out"
            bc.build(src, out, resize=fake_resize([]))
            self.assertTrue((out / "common/旧的.jpg").exists())

            (src / "普通/旧的.png").unlink()
            cards = bc.build(src, out, resize=fake_resize([]))
            self.assertFalse((out / "common/旧的.jpg").exists())
            self.assertTrue((out / "common/哪吒.jpg").exists())
            self.assertEqual([c["name"] for c in cards], ["哪吒"])

    def test_unchanged_images_are_not_resized_again(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            src = make_source(d / "src", ["普通/哪吒.png"])
            out = d / "out"
            bc.build(src, out, resize=fake_resize([]))
            calls = []
            bc.build(src, out, resize=fake_resize(calls))
            self.assertEqual(calls, [])

            (src / "普通/哪吒.png").write_bytes(b"new-image")
            bc.build(src, out, resize=fake_resize(calls))
            self.assertEqual(len(calls), 1)


if __name__ == "__main__":
    unittest.main()
