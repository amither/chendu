#!/usr/bin/env python3
"""Build the card resource pack from a folder of character art.

The source folder holds one subfolder per rarity:

    <source>/传说/孙悟空.png
    <source>/稀有/唐僧.png
    <source>/普通/哪吒.png

Each image becomes one card. The app knows nothing about the characters: it
reads app/public/cards/manifest.json, so adding art and re-running this is all
it takes to add a card.

Usage:
  python3 scripts/build_cards.py [SOURCE_DIR]        # default: the path below
"""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SOURCE = Path.home() / "Downloads" / "西游记人物卡片"
OUT_DIR = ROOT / "app" / "public" / "cards"
RARITY_DIRS = {"传说": "legendary", "稀有": "rare", "普通": "common"}
ORDER = ["legendary", "rare", "common"]
SUFFIXES = {".png", ".jpg", ".jpeg", ".webp", ".heic"}
SIZE = 512  # square thumbnails: a card is never shown bigger than this


def scan(source):
    """Every image in the rarity folders, as card records."""
    dirs = [d for d in RARITY_DIRS if (source / d).is_dir()]
    if not dirs:
        sys.exit(f"{source} 里没有 传说/稀有/普通 任何一个子目录")
    cards = []
    for folder in sorted(dirs, key=lambda d: ORDER.index(RARITY_DIRS[d])):
        rarity = RARITY_DIRS[folder]
        for path in sorted((source / folder).iterdir()):
            if path.name.startswith(".") or path.suffix.lower() not in SUFFIXES:
                continue
            cards.append({"id": f"{rarity}/{path.stem}", "name": path.stem, "rarity": rarity,
                          "img": f"cards/{rarity}/{path.stem}.jpg", "source": path})
    return cards


def resize_with_sips(src, dst, size):
    subprocess.run(
        ["sips", "-s", "format", "jpeg", "-s", "formatOptions", "82", "-z", str(size), str(size),
         str(src), "--out", str(dst)],
        check=True, capture_output=True,
    )


def build(source, out_dir, resize=resize_with_sips):
    cards = scan(source)
    wanted = set()
    for card in cards:
        dst = out_dir / card["rarity"] / f"{card['name']}.jpg"
        wanted.add(dst)
        dst.parent.mkdir(parents=True, exist_ok=True)
        # Skip art that hasn't changed since the last build.
        if not dst.exists() or dst.stat().st_mtime < card["source"].stat().st_mtime:
            resize(card["source"], dst, SIZE)

    for stale in out_dir.rglob("*.jpg"):
        if stale not in wanted:
            stale.unlink()
    for folder in out_dir.iterdir():
        if folder.is_dir() and not any(folder.iterdir()):
            folder.rmdir()

    cards = [{k: v for k, v in c.items() if k != "source"} for c in cards]
    (out_dir / "manifest.json").write_text(
        json.dumps({"version": 1, "cards": cards}, ensure_ascii=False, indent=1))
    return cards


if __name__ == "__main__":
    source = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SOURCE
    built = build(source, OUT_DIR)
    counts = {r: sum(c["rarity"] == r for c in built) for r in ORDER}
    print(f"{len(built)} 张卡片 → {OUT_DIR}", file=sys.stderr)
    print("  " + "  ".join(f"{r} {n}" for r, n in counts.items()), file=sys.stderr)
