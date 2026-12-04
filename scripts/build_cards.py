#!/usr/bin/env python3
"""Build the card resource pack from folders of card art, one folder per series.

Each source folder is one series, named after the folder with a trailing
「卡片」/「人物卡片」 dropped, and holds one subfolder per rarity:

    <source>/传说/孙悟空.png
    <source>/稀有/唐僧.png
    <source>/普通/哪吒.png

Facts live in the repo, one file per series, keyed by card name:

    scripts/card_facts/<series>.json     {"哪吒": "一句给孩子看的话", ...}

Each image becomes one card. The app knows nothing about the cards: it reads
app/public/cards/manifest.json, so adding art and re-running this is all it
takes to add a card or a whole series.

Usage:
  python3 scripts/build_cards.py [SOURCE_DIR ...]    # default: the folders below
"""
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SOURCES = [Path.home() / "Downloads" / n for n in ("西游记人物卡片", "昆虫卡片")]
OUT_DIR = ROOT / "app" / "public" / "cards"
RARITY_DIRS = {"传说": "legendary", "稀有": "rare", "普通": "common"}
ORDER = ["legendary", "rare", "common"]
SUFFIXES = {".png", ".jpg", ".jpeg", ".webp", ".heic"}
FACTS_DIR = ROOT / "scripts" / "card_facts"
SIZE = 512  # square thumbnails: a card is never shown bigger than this


def series_name(source):
    """「昆虫卡片」→「昆虫」, so the folder name reads as a series, not a pile of files."""
    return re.sub(r"(人物)?卡片$", "", source.name) or source.name


def read_facts(series, facts_dir=FACTS_DIR):
    """The one-line 小知识 of each card, keyed by name; missing file means none."""
    path = Path(facts_dir) / f"{series}.json"
    if not path.exists():
        return {}
    try:
        facts = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        sys.exit(f"{path} 不是合法的 JSON：{e}")
    return {k: v.strip() for k, v in facts.items() if isinstance(v, str) and v.strip()}


def scan(source, facts_dir=FACTS_DIR):
    """Every image in the rarity folders of one series, as card records."""
    dirs = [d for d in RARITY_DIRS if (source / d).is_dir()]
    if not dirs:
        sys.exit(f"{source} 里没有 传说/稀有/普通 任何一个子目录")
    series = series_name(source)
    facts = read_facts(series, facts_dir)
    cards = []
    for folder in sorted(dirs, key=lambda d: ORDER.index(RARITY_DIRS[d])):
        rarity = RARITY_DIRS[folder]
        for path in sorted((source / folder).iterdir()):
            if path.name.startswith(".") or path.suffix.lower() not in SUFFIXES:
                continue
            card = {
                "id": f"{series}/{rarity}/{path.stem}",  # what a collection remembers
                "name": path.stem,
                "rarity": rarity,
                "series": series,
                "img": f"cards/{series}/{rarity}/{path.stem}.jpg",
                "source": path,
            }
            if facts.get(path.stem):
                card["fact"] = facts[path.stem]
            cards.append(card)
    return cards


def resize_with_sips(src, dst, size):
    subprocess.run(
        ["sips", "-s", "format", "jpeg", "-s", "formatOptions", "82", "-z", str(size), str(size),
         str(src), "--out", str(dst)],
        check=True, capture_output=True,
    )


def build(sources, out_dir, resize=resize_with_sips):
    cards = [card for source in sources for card in scan(source)]
    ids = [c["id"] for c in cards]
    duplicates = sorted({i for i in ids if ids.count(i) > 1})
    if duplicates:
        sys.exit(f"卡片重名了：{'、'.join(duplicates)}")

    wanted = set()
    for card in cards:
        dst = out_dir / card["img"][len("cards/"):]
        wanted.add(dst)
        dst.parent.mkdir(parents=True, exist_ok=True)
        # Skip art that hasn't changed since the last build.
        if not dst.exists() or dst.stat().st_mtime < card["source"].stat().st_mtime:
            resize(card["source"], dst, SIZE)

    for stale in out_dir.rglob("*.jpg"):
        if stale not in wanted:
            stale.unlink()
    for folder in sorted(out_dir.rglob("*"), key=lambda p: len(p.parts), reverse=True):
        if folder.is_dir() and not any(folder.iterdir()):
            folder.rmdir()

    cards = [{k: v for k, v in c.items() if k != "source"} for c in cards]
    (out_dir / "manifest.json").write_text(
        json.dumps({"version": 1, "cards": cards}, ensure_ascii=False, indent=1))
    return cards


if __name__ == "__main__":
    sources = [Path(a) for a in sys.argv[1:]] or DEFAULT_SOURCES
    built = build(sources, OUT_DIR)
    print(f"{len(built)} 张卡片 → {OUT_DIR}", file=sys.stderr)
    for source in sources:
        series = series_name(source)
        counts = {r: sum(c["series"] == series and c["rarity"] == r for c in built) for r in ORDER}
        print(f"  {series}: " + "  ".join(f"{r} {n}" for r, n in counts.items()), file=sys.stderr)
