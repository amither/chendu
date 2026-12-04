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
            src = make_source(Path(d) / "西游记人物卡片", [
                "传说/孙悟空.png", "稀有/唐僧.PNG", "普通/哪吒.jpg", "普通/土地公.jpeg",
                "普通/.DS_Store", "普通/说明.txt", "别的/路人.png",
            ])
            found = bc.scan(src)
            self.assertEqual(
                sorted((c["rarity"], c["name"]) for c in found),
                [("common", "哪吒"), ("common", "土地公"), ("legendary", "孙悟空"), ("rare", "唐僧")],
            )

    def test_a_card_belongs_to_the_series_named_by_its_folder(self):
        with tempfile.TemporaryDirectory() as d:
            src = make_source(Path(d) / "昆虫卡片", ["传说/兰花螳螂.png"])
            card = bc.scan(src)[0]
            self.assertEqual(card["series"], "昆虫")
            self.assertEqual(card["id"], "昆虫/legendary/兰花螳螂")
            self.assertEqual(card["img"], "cards/昆虫/legendary/兰花螳螂.jpg")

    def test_series_name_drops_the_trailing_word(self):
        self.assertEqual(bc.series_name(Path("/x/昆虫卡片")), "昆虫")
        self.assertEqual(bc.series_name(Path("/x/西游记人物卡片")), "西游记")
        self.assertEqual(bc.series_name(Path("/x/恐龙")), "恐龙")

    def test_scan_rejects_a_source_without_any_rarity_folder(self):
        with tempfile.TemporaryDirectory() as d:
            make_source(Path(d), ["图片/x.png"])
            with self.assertRaises(SystemExit):
                bc.scan(Path(d))


class FactTest(unittest.TestCase):
    def test_facts_are_attached_by_card_name(self):
        with tempfile.TemporaryDirectory() as d:
            src = make_source(Path(d) / "昆虫卡片", ["普通/蜜蜂.png", "普通/蚂蚁.png"])
            facts = Path(d) / "facts"
            facts.mkdir()
            (facts / "昆虫.json").write_text('{"蜜蜂": "跳八字舞告诉同伴花在哪里"}', encoding="utf-8")
            cards = {c["name"]: c for c in bc.scan(src, facts)}
            self.assertEqual(cards["蜜蜂"]["fact"], "跳八字舞告诉同伴花在哪里")
            self.assertNotIn("fact", cards["蚂蚁"])  # no fact, no empty field

    def test_blank_and_non_string_facts_are_ignored(self):
        with tempfile.TemporaryDirectory() as d:
            src = make_source(Path(d) / "昆虫卡片", ["普通/蜜蜂.png", "普通/蚂蚁.png"])
            facts = Path(d) / "facts"
            facts.mkdir()
            (facts / "昆虫.json").write_text('{"蜜蜂": "  ", "蚂蚁": 3}', encoding="utf-8")
            self.assertTrue(all("fact" not in c for c in bc.scan(src, facts)))

    def test_a_broken_facts_file_stops_the_build(self):
        with tempfile.TemporaryDirectory() as d:
            src = make_source(Path(d) / "昆虫卡片", ["普通/蜜蜂.png"])
            facts = Path(d) / "facts"
            facts.mkdir()
            (facts / "昆虫.json").write_text("{不是 json", encoding="utf-8")
            with self.assertRaises(SystemExit):
                bc.scan(src, facts)

    def test_a_series_without_facts_still_builds(self):
        with tempfile.TemporaryDirectory() as d:
            src = make_source(Path(d) / "恐龙卡片", ["普通/霸王龙.png"])
            self.assertTrue(all("fact" not in c for c in bc.scan(src, Path(d) / "nothing")))

    def test_the_repo_ships_facts_for_every_insect_card(self):
        cards = bc.scan(Path.home() / "Downloads" / "昆虫卡片")
        facts = bc.read_facts("昆虫")
        self.assertTrue(cards, "昆虫卡片 目录不见了")  # only runs where the art exists
        self.assertEqual(sorted(c["name"] for c in cards if "fact" not in c), [])


class BuildTest(unittest.TestCase):
    def test_build_writes_images_and_a_manifest(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            src = make_source(d / "西游记人物卡片", ["传说/孙悟空.png", "普通/哪吒.png"])
            out = d / "out"
            calls = []
            cards = bc.build([src], out, resize=fake_resize(calls))

            self.assertEqual([c["id"] for c in cards], ["西游记/legendary/孙悟空", "西游记/common/哪吒"])
            self.assertEqual(cards[0], {
                "id": "西游记/legendary/孙悟空", "name": "孙悟空", "rarity": "legendary",
                "series": "西游记", "img": "cards/西游记/legendary/孙悟空.jpg",
            })
            self.assertTrue((out / "西游记/legendary/孙悟空.jpg").exists())
            self.assertTrue((out / "西游记/common/哪吒.jpg").exists())
            self.assertEqual([c[2] for c in calls], [bc.SIZE, bc.SIZE])

            manifest = json.loads((out / "manifest.json").read_text())
            self.assertEqual(manifest["version"], 1)
            self.assertEqual(len(manifest["cards"]), 2)

    def test_several_series_share_one_pack(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            wu = make_source(d / "西游记人物卡片", ["传说/孙悟空.png"])
            bugs = make_source(d / "昆虫卡片", ["传说/兰花螳螂.png", "普通/蜜蜂.png"])
            cards = bc.build([wu, bugs], d / "out", resize=fake_resize([]))
            self.assertEqual([c["series"] for c in cards], ["西游记", "昆虫", "昆虫"])
            self.assertEqual(
                [c["img"] for c in cards],
                ["cards/西游记/legendary/孙悟空.jpg", "cards/昆虫/legendary/兰花螳螂.jpg",
                 "cards/昆虫/common/蜜蜂.jpg"],
            )

    def test_the_same_name_in_two_series_is_fine_but_twice_in_one_is_not(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            a = make_source(d / "芦苇卡片", ["普通/蝴蝶.png"])
            b = make_source(d / "蝴蝶卡片", ["普通/蝴蝶.png"])
            with self.assertRaises(SystemExit):
                bc.build([a, a], d / "out", resize=fake_resize([]))
            bc.build([a, b], d / "out", resize=fake_resize([]))  # different series, no clash

    def test_rebuild_drops_images_that_left_the_source(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            src = make_source(d / "西游记人物卡片", ["普通/哪吒.png", "普通/旧的.png"])
            out = d / "out"
            bc.build([src], out, resize=fake_resize([]))
            self.assertTrue((out / "西游记/common/旧的.jpg").exists())

            (src / "普通/旧的.png").unlink()
            cards = bc.build([src], out, resize=fake_resize([]))
            self.assertFalse((out / "西游记/common/旧的.jpg").exists())
            self.assertTrue((out / "西游记/common/哪吒.jpg").exists())
            self.assertEqual([c["name"] for c in cards], ["哪吒"])

    def test_a_series_that_disappears_leaves_the_pack_entirely(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            wu = make_source(d / "西游记人物卡片", ["普通/哪吒.png"])
            bugs = make_source(d / "昆虫卡片", ["普通/蜜蜂.png"])
            out = d / "out"
            bc.build([wu, bugs], out, resize=fake_resize([]))
            cards = bc.build([bugs], out, resize=fake_resize([]))
            self.assertEqual([c["series"] for c in cards], ["昆虫"])
            self.assertFalse((out / "西游记").exists())  # the emptied folder goes too

    def test_unchanged_images_are_not_resized_again(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            src = make_source(d / "西游记人物卡片", ["普通/哪吒.png"])
            out = d / "out"
            bc.build([src], out, resize=fake_resize([]))
            calls = []
            bc.build([src], out, resize=fake_resize(calls))
            self.assertEqual(calls, [])

            (src / "普通/哪吒.png").write_bytes(b"new-image")
            bc.build([src], out, resize=fake_resize(calls))
            self.assertEqual(len(calls), 1)


if __name__ == "__main__":
    unittest.main()
