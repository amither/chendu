#!/usr/bin/env python3
"""Fetch 337 morning-reading data from the HHCD backend, rate-limited.

Usage:
  HHCD_TOKEN=... python3 scripts/fetch.py full-cn 7 31   # 语文册 id：完整详情 + 音频
  HHCD_TOKEN=... python3 scripts/fetch.py full-en 1      # 英语计划 id：完整详情 + 音频
  HHCD_TOKEN=... python3 scripts/fetch.py text-cn 8 32   # 只要排课表 + 原文（无详情、无音频）
  python3 scripts/fetch.py audio                          # 下载 data/raw 中引用的音频

Output goes to data/raw/. Re-running skips files that already exist.
"""
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

BASE = "https://hhxdc.bangkao.com/xdcapi/"
ACCESS_TOKEN = "fb4734a9e20a6e0b83a9d30c2a21cf5c6dad4320"
API_INTERVAL = 1.0   # seconds between API calls
AUDIO_INTERVAL = 0.5  # seconds between audio downloads
RAW = Path(__file__).resolve().parent.parent / "data" / "raw"

_last = 0.0


def throttle(interval):
    global _last
    wait = _last + interval - time.time()
    if wait > 0:
        time.sleep(wait)
    _last = time.time()


def api(path, body):
    token = os.environ["HHCD_TOKEN"]
    for attempt in range(4):
        throttle(API_INTERVAL)
        req = urllib.request.Request(
            BASE + path,
            data=json.dumps(body).encode(),
            headers={"Content-Type": "application/json", "token": token, "accessToken": ACCESS_TOKEN},
        )
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                res = json.load(r)
            if res.get("code") == 200:
                return res
            print(f"  ! {path} {body} -> {res.get('code')} {res.get('msg')}", file=sys.stderr)
            if res.get("code") in (401, 10401, 40001):
                sys.exit("token 失效")
        except Exception as e:  # network error: back off and retry
            print(f"  ! {path} {e}", file=sys.stderr)
        time.sleep(2 ** attempt * 3)
    raise RuntimeError(f"failed: {path} {body}")


def save(rel, obj):
    p = RAW / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, ensure_ascii=False, indent=1))


def exists(rel):
    return (RAW / rel).exists()


def cn_weeks(grade_id):
    weeks = api("learn/morningReadRecord/getWeekList", {"grade_id": grade_id})["data"]
    for w in weeks:
        rel = f"cn/{grade_id}/week{w['week']:02d}.json"
        if not exists(rel):
            print(f"cn {grade_id} week {w['week']}")
            save(rel, api("learn/morningReadRecord/getWeekDetail", {"grade_id": grade_id, "week": w["week"]})["data"])
        yield json.loads((RAW / rel).read_text())


def fetch_cn(grade_id, full):
    poem_ids = set()
    for wk in cn_weeks(grade_id):
        for week in wk["weeks"]:
            for day in week["days"]:
                poem_ids.update(r["poem_id"] for r in day["records"])
    if not full:
        return
    for pid in sorted(poem_ids):
        rel = f"poems/{pid}.json"
        if not exists(rel):
            print(f"poem {pid}")
            save(rel, api("xsc/poem/getPoemDetail", {"poem_id": pid})["data"])


def fetch_en(book_id):
    weeks = api("learn/xdcMorningReadRecord/getWeekList", {"type": 2, "book_id": book_id})["data"]
    ids = set()
    for w in weeks:
        rel = f"en/{book_id}/week{int(w['week']):02d}.json"
        if not exists(rel):
            print(f"en {book_id} week {w['week']}")
            save(rel, api("learn/xdcMorningReadRecord/getWeekDetail", {"type": 2, "book_id": book_id, "week": w["week"]})["data"])
        for week in json.loads((RAW / rel).read_text())["weeks"]:
            for day in week["days"]:
                ids.update(r["situational_id"] for r in day["records"])
    for sid in sorted(ids):
        rel = f"prose/{sid}.json"
        if not exists(rel):
            print(f"prose {sid}")
            save(rel, api("external/situationalProse/getInfo", {"id": sid, "book_id": book_id, "unit_id": 0, "isAsc": "desc"})["data"])


def audio_urls():
    for p in (RAW / "poems").glob("*.json"):
        d = json.loads(p.read_text())
        if d.get("audio_url"):
            yield d["audio_url"]
        for item in d.get("detail_list") or []:
            if item.get("audio_url"):
                yield item["audio_url"]
    for p in (RAW / "prose").glob("*.json"):
        for s in json.loads(p.read_text()).get("sentence_list") or []:
            if s.get("audio"):
                yield s["audio"]


def fetch_audio():
    out = RAW.parent / "audio"
    urls = sorted(set(audio_urls()))
    for i, url in enumerate(urls, 1):
        dest = out / url.split("://", 1)[1].split("/", 1)[1]
        if dest.exists():
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        throttle(AUDIO_INTERVAL)
        print(f"audio {i}/{len(urls)}")
        for attempt in range(3):
            try:
                with urllib.request.urlopen(url, timeout=30) as r:
                    data = r.read()
                dest.with_suffix(".part").write_bytes(data)
                dest.with_suffix(".part").rename(dest)
                break
            except Exception as e:
                print(f"  ! {url} {e}", file=sys.stderr)
                time.sleep(2 ** attempt * 3)


def main():
    cmd, ids = sys.argv[1], [int(x) for x in sys.argv[2:]]
    if cmd == "full-cn":
        for g in ids:
            fetch_cn(g, full=True)
    elif cmd == "text-cn":
        for g in ids:
            fetch_cn(g, full=False)
    elif cmd == "full-en":
        for b in ids:
            fetch_en(b)
    elif cmd == "audio":
        fetch_audio()
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
