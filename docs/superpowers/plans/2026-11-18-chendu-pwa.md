# 337 晨读 PWA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做一个 iPad 上用的 337 晨读 PWA（语文和英语），App 本体公开部署到 GitHub Pages，晨读内容通过私有 zip 内容包导入到本机。

**Architecture:**
- `scripts/build_pack.py` 把 `data/raw` 转成统一格式的内容包。
- `app/` 是 Vue 3 PWA。纯逻辑（进度、连续天数、高亮、内容包校验）放在 `src/lib/`，用 Vitest 测试；数据存在 IndexedDB（`idb`）；页面状态放在一个 Pinia store 里。
- 音频播放、TTS 和录音用浏览器 API，在 iPad 实机上验收。

**Tech Stack:** Python 3（仅标准库，测试用 unittest）、Vue 3、Vite、vite-plugin-pwa、Pinia、vue-router（hash 模式）、idb、fflate、pinyin-pro、Vitest、fake-indexeddb、GitHub Actions/Pages。

**Spec:** `docs/superpowers/specs/2026-11-18-chendu-pwa-design.md`

**和 spec 不同的几处（已定）：**
- 机器上没有 pytest，Python 测试改用标准库 unittest。
- 文字包的篇目 id 用 `cnt-{poem_id}` 前缀，避免和一年级精校篇目 `cn-{poem_id}` 撞 id，否则后导入的文字包会覆盖掉精校版。
- 230MB 的包不能整个读进内存再写一个大事务，iPad 会崩。所以导入是流式的：每个音频单独写入，记下已写的 key，最后在一个事务里写 packs/plans/pieces。出错时删除本次已写的音频，这就是"回滚"。导入进度用文字显示（"写入音频 n 个"）。

**环境注意：** 本机 `~/.npm` 有权限问题，所有 npm 命令前加 `npm_config_cache=$TMPDIR/npm-cache`。

---

## 文件结构

```
scripts/build_pack.py          data/raw → dist-packs/chendu-g1.zip, chendu-text.zip
scripts/make_icons.py          生成 PWA 图标 PNG（纯标准库）
tests/test_build_pack.py       unittest
app/
  package.json, vite.config.js, index.html
  public/icon-192.png, icon-512.png, apple-touch-icon.png
  src/main.js                  挂载 Vue/Pinia/Router，注册 SW
  src/router.js                hash 路由
  src/App.vue
  src/style.css                全局大字号、横竖屏布局
  src/lib/db.js                IndexedDB schema（idb）
  src/lib/progress.js          纯函数：当日条目、推进
  src/lib/streak.js            纯函数：日期 key、打卡、分科连续天数、星星
  src/lib/highlight.js         纯函数：字数统计、时间估算、当前行
  src/lib/piece.js             行文本、逐字拼音（缺失时用 pinyin-pro 生成）
  src/lib/pack.js              流式解压、校验、导入
  src/lib/recordings.js        录音的增删查、分组
  src/lib/recorder.js          MediaRecorder 封装
  src/lib/player.js            范读播放（真人音频 / TTS）+ 行回调
  src/stores/app.js            Pinia store
  src/components/PinyinLine.vue
  src/components/LongPress.vue
  src/views/Home.vue, DayList.vue, Reader.vue, Settings.vue, Recordings.vue
  tests/*.test.js
.github/workflows/deploy.yml
```

---

### Task 1: 内容包构建脚本

**Files:**
- Create: `scripts/build_pack.py`
- Test: `tests/test_build_pack.py`

- [ ] **Step 1: 写失败测试**

`tests/test_build_pack.py`：

```python
import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_pack as bp  # noqa: E402

WEEK = {"weeks": [{"week": "1", "days": [
    {"day": "1", "records": [
        {"poem_id": 1172, "total_times": "2", "poem_title": "咏鹅", "author_name": "骆宾王",
         "dynasty": "唐代", "form_title": "诗", "content": "鹅，鹅，鹅，曲项向天歌。\r\n白毛浮绿水，红掌拨清波。"}]},
    {"day": "2", "records": [
        {"poem_id": 1172, "total_times": "1", "poem_title": "咏鹅", "author_name": "骆宾王",
         "dynasty": "唐代", "form_title": "诗", "content": "鹅，鹅，鹅，曲项向天歌。\n白毛浮绿水，红掌拨清波。"}]}]}]}

POEM = {
    "poem_id": 1172, "poem_title": "咏鹅", "author_name": "骆宾王", "dynasty": "唐代", "form_title": "诗",
    "audio_url": "https://xdimgs.xd6.cn/audio/xsc/poems/content/a_1172.mp3",
    "content_detail": json.dumps([{"z": [{"c": "鹅", "p": "é"}, {"c": "，", "p": ""}]}]),
    "detail_list": [
        {"type": 2, "info_json": json.dumps(["鹅，弯曲着脖子向天高歌。"]), "audio_url": None},
        {"type": 3, "info_json": json.dumps([{"list": [{"title": "曲项", "content": "弯曲的脖颈"}]}]), "audio_url": None},
    ],
}

PROSE = {"id": 104688, "title": "Apple Apple I Love You", "title_translate": "苹果苹果我爱你",
         "sentence_list": [{"sentence_content": "Apple round, apple red,\n", "translate": "苹果圆，苹果红，",
                            "audio": "https://xdimgs.xd6.cn/situational/prose/s_1.mp3"}]}

EN_WEEK = {"weeks": [{"week": "1", "days": [
    {"day": "1", "records": [{"situational_id": 104688, "total_times": "2"}]}]}]}


class ConvertTest(unittest.TestCase):
    def test_audio_path(self):
        self.assertEqual(bp.audio_path("https://xdimgs.xd6.cn/audio/x/a.mp3"), "audio/audio/x/a.mp3")

    def test_split_lines(self):
        self.assertEqual(bp.split_lines("a\r\n\n b \n"), ["a", "b"])

    def test_cn_plan(self):
        plan = bp.build_plan("cn", 7, [WEEK], "cn")
        self.assertEqual(plan["id"], "cn-7")
        self.assertEqual(plan["title"], "一年级上")
        self.assertEqual(plan["order"], 0)
        self.assertEqual(plan["weeks"][0]["week"], 1)
        self.assertEqual(plan["weeks"][0]["days"][1], {"day": 2, "items": [{"pieceId": "cn-1172", "times": 1}]})

    def test_text_plan_uses_cnt_prefix(self):
        plan = bp.build_plan("cn", 8, [WEEK], "cnt")
        self.assertEqual(plan["weeks"][0]["days"][0]["items"][0]["pieceId"], "cnt-1172")

    def test_en_plan(self):
        plan = bp.build_plan("en", 1, [EN_WEEK], "en")
        self.assertEqual(plan["id"], "en-1")
        self.assertEqual(plan["subject"], "en")
        self.assertEqual(plan["weeks"][0]["days"][0]["items"], [{"pieceId": "en-104688", "times": 2}])

    def test_cn_piece_full(self):
        p = bp.cn_piece_full(POEM)
        self.assertEqual(p["id"], "cn-1172")
        self.assertEqual(p["subject"], "cn")
        self.assertEqual(p["lines"], [{"chars": [{"c": "鹅", "p": "é"}, {"c": "，", "p": ""}]}])
        self.assertEqual(p["audio"], "audio/audio/xsc/poems/content/a_1172.mp3")
        self.assertEqual(p["translation"], ["鹅，弯曲着脖子向天高歌。"])
        self.assertEqual(p["notes"], [{"title": "曲项", "content": "弯曲的脖颈"}])

    def test_cn_piece_text(self):
        p = bp.cn_piece_text(WEEK["weeks"][0]["days"][0]["records"][0])
        self.assertEqual(p["id"], "cnt-1172")
        self.assertEqual(p["lines"], [{"text": "鹅，鹅，鹅，曲项向天歌。"}, {"text": "白毛浮绿水，红掌拨清波。"}])
        self.assertNotIn("audio", p)

    def test_en_piece(self):
        p = bp.en_piece(PROSE)
        self.assertEqual(p["id"], "en-104688")
        self.assertEqual(p["titleTranslate"], "苹果苹果我爱你")
        self.assertEqual(p["lines"], [{"text": "Apple round, apple red,", "translate": "苹果圆，苹果红，",
                                       "audio": "audio/situational/prose/s_1.mp3"}])


class WritePackTest(unittest.TestCase):
    def test_write_pack(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            audio_root = d / "audio"
            (audio_root / "audio/xsc/poems/content").mkdir(parents=True)
            (audio_root / "audio/xsc/poems/content/a_1172.mp3").write_bytes(b"mp3")
            plan = bp.build_plan("cn", 7, [WEEK], "cn")
            piece = bp.cn_piece_full(POEM)
            out = d / "p.zip"
            bp.write_pack(out, "g1", "一年级", [plan], [piece], audio_root)
            with zipfile.ZipFile(out) as z:
                names = z.namelist()
                self.assertEqual(names[0], "manifest.json")
                self.assertEqual(json.loads(z.read("manifest.json")),
                                 {"id": "g1", "version": 1, "title": "一年级", "plans": ["cn-7"]})
                self.assertIn("plans/cn-7.json", names)
                self.assertIn("pieces/cn-1172.json", names)
                self.assertEqual(z.read("audio/audio/xsc/poems/content/a_1172.mp3"), b"mp3")

    def test_missing_audio_raises(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(FileNotFoundError):
                bp.write_pack(Path(d) / "p.zip", "g1", "x", [bp.build_plan("cn", 7, [WEEK], "cn")],
                              [bp.cn_piece_full(POEM)], Path(d))


@unittest.skipUnless((ROOT / "data/raw/poems").exists(), "需要本地抓取的数据")
class RealDataTest(unittest.TestCase):
    def test_build_real_packs(self):
        with tempfile.TemporaryDirectory() as d:
            g1, text = bp.build_all(ROOT / "data", Path(d))
            with zipfile.ZipFile(g1) as z:
                names = z.namelist()
                self.assertEqual(sum(n.startswith("pieces/cn-") for n in names), 288)
                self.assertEqual(sum(n.startswith("pieces/en-") for n in names), 56)
                g1_ids = {n for n in names if n.startswith("pieces/")}
            with zipfile.ZipFile(text) as z:
                text_ids = {n for n in z.namelist() if n.startswith("pieces/")}
                self.assertFalse(any(n.startswith("audio/") for n in z.namelist()))
            self.assertFalse(g1_ids & text_ids)
            self.assertTrue(all(n.startswith("pieces/cnt-") for n in text_ids))


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `python3 -m unittest discover -s tests -v`
Expected: 报错 `ModuleNotFoundError: No module named 'build_pack'`

- [ ] **Step 3: 实现**

`scripts/build_pack.py`：

```python
#!/usr/bin/env python3
"""Convert data/raw into importable content packs.

Usage: python3 scripts/build_pack.py   → dist-packs/chendu-g1.zip, dist-packs/chendu-text.zip
"""
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CN_ORDER = [7, 31, 8, 32, 9, 33, 10, 34, 11, 35, 12, 36]
CN_TITLES = {7: "一年级上", 31: "一年级下", 8: "二年级上", 32: "二年级下", 9: "三年级上", 33: "三年级下",
             10: "四年级上", 34: "四年级下", 11: "五年级上", 35: "五年级下", 12: "六年级上", 36: "六年级下"}
EN_TITLES = {1: "英语初级（1-2年级）"}
G1_CN = [7, 31]
G1_EN = [1]
TEXT_CN = [8, 32, 9, 33, 10, 34, 11, 35, 12, 36]


def audio_path(url):
    return "audio/" + url.split("://", 1)[1].split("/", 1)[1]


def split_lines(text):
    return [line.strip() for line in text.replace("\r\n", "\n").split("\n") if line.strip()]


def build_plan(subject, source_id, week_files, prefix):
    """prefix: 'cn' / 'cnt' / 'en' — piece id prefix used in items."""
    key = "poem_id" if subject == "cn" else "situational_id"
    weeks = []
    for wf in week_files:
        for w in wf["weeks"]:
            weeks.append({"week": int(w["week"]), "days": [
                {"day": int(d["day"]),
                 "items": [{"pieceId": f"{prefix}-{r[key]}", "times": int(r["total_times"])} for r in d["records"]]}
                for d in w["days"]]})
    weeks.sort(key=lambda w: w["week"])
    if subject == "cn":
        return {"id": f"cn-{source_id}", "subject": "cn", "title": CN_TITLES[source_id],
                "order": CN_ORDER.index(source_id), "weeks": weeks}
    return {"id": f"en-{source_id}", "subject": "en", "title": EN_TITLES[source_id], "order": source_id, "weeks": weeks}


def _info(detail_list, type_):
    for item in detail_list or []:
        if item.get("type") == type_ and item.get("info_json"):
            return json.loads(item["info_json"])
    return None


def cn_piece_full(d):
    piece = {
        "id": f"cn-{d['poem_id']}", "subject": "cn", "title": d["poem_title"],
        "author": d.get("author_name"), "dynasty": d.get("dynasty"), "form": d.get("form_title"),
        "lines": [{"chars": [{"c": z["c"], "p": z.get("p") or ""} for z in row["z"]]}
                  for row in json.loads(d["content_detail"])],
        "audio": audio_path(d["audio_url"]),
    }
    translation = _info(d.get("detail_list"), 2)
    if translation:
        piece["translation"] = translation
    notes = _info(d.get("detail_list"), 3)
    if notes:
        piece["notes"] = [{"title": n["title"], "content": n["content"]} for n in notes[0]["list"]]
    return piece


def cn_piece_text(r):
    return {"id": f"cnt-{r['poem_id']}", "subject": "cn", "title": r["poem_title"],
            "author": r.get("author_name"), "dynasty": r.get("dynasty"), "form": r.get("form_title"),
            "lines": [{"text": line} for line in split_lines(r["content"])]}


def en_piece(d):
    return {"id": f"en-{d['id']}", "subject": "en", "title": d["title"],
            "titleTranslate": d.get("title_translate"),
            "lines": [{"text": s["sentence_content"].strip(), "translate": (s.get("translate") or "").strip(),
                       "audio": audio_path(s["audio"])} for s in d["sentence_list"]]}


def piece_audio(piece):
    paths = [piece["audio"]] if piece.get("audio") else []
    return paths + [line["audio"] for line in piece["lines"] if line.get("audio")]


def write_pack(out, pack_id, title, plans, pieces, audio_root):
    audio = sorted({p for piece in pieces for p in piece_audio(piece)})
    for path in audio:
        if not (audio_root / path.removeprefix("audio/")).exists():
            raise FileNotFoundError(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    dump = lambda o: json.dumps(o, ensure_ascii=False)  # noqa: E731
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", dump({"id": pack_id, "version": 1, "title": title,
                                          "plans": [p["id"] for p in plans]}))
        for p in plans:
            z.writestr(f"plans/{p['id']}.json", dump(p))
        for p in pieces:
            z.writestr(f"pieces/{p['id']}.json", dump(p))
        for path in audio:
            z.write(audio_root / path.removeprefix("audio/"), path, compress_type=zipfile.ZIP_STORED)
    return out


def _weeks(raw, subject, source_id):
    return [json.loads(f.read_text()) for f in sorted((raw / subject / str(source_id)).glob("week*.json"))]


def _records(week_files):
    for wf in week_files:
        for w in wf["weeks"]:
            for d in w["days"]:
                yield from d["records"]


def build_all(data_dir, out_dir):
    raw = data_dir / "raw"
    plans, pieces = [], {}
    for g in G1_CN:
        weeks = _weeks(raw, "cn", g)
        plans.append(build_plan("cn", g, weeks, "cn"))
        for r in _records(weeks):
            pid = r["poem_id"]
            if f"cn-{pid}" not in pieces:
                pieces[f"cn-{pid}"] = cn_piece_full(json.loads((raw / "poems" / f"{pid}.json").read_text()))
    for b in G1_EN:
        weeks = _weeks(raw, "en", b)
        plans.append(build_plan("en", b, weeks, "en"))
        for r in _records(weeks):
            sid = r["situational_id"]
            if f"en-{sid}" not in pieces:
                pieces[f"en-{sid}"] = en_piece(json.loads((raw / "prose" / f"{sid}.json").read_text()))
    g1 = write_pack(out_dir / "chendu-g1.zip", "g1", "一年级（语文上下册 + 英语初级）", plans,
                    list(pieces.values()), data_dir / "audio")

    plans, pieces = [], {}
    for g in TEXT_CN:
        weeks = _weeks(raw, "cn", g)
        plans.append(build_plan("cn", g, weeks, "cnt"))
        for r in _records(weeks):
            pieces.setdefault(f"cnt-{r['poem_id']}", cn_piece_text(r))
    text = write_pack(out_dir / "chendu-text.zip", "text", "二到六年级语文（原文）", plans,
                      list(pieces.values()), data_dir / "audio")
    return g1, text


if __name__ == "__main__":
    for p in build_all(ROOT / "data", ROOT / "dist-packs"):
        print(p, f"{p.stat().st_size / 1e6:.1f} MB", file=sys.stderr)
```

- [ ] **Step 4: 运行测试，确认通过**

Run: `python3 -m unittest discover -s tests -v`
Expected: 全部 OK（本机有 data，所以 RealDataTest 也会跑）。

- [ ] **Step 5: 生成真实内容包**

Run: `python3 scripts/build_pack.py && ls -la dist-packs`
Expected: `chendu-g1.zip` 约 230MB，`chendu-text.zip` 约 1MB。

- [ ] **Step 6: 提交**

```bash
git add scripts/build_pack.py tests/test_build_pack.py
git commit -m "feat: build importable content packs from fetched data"
```

---

### Task 2: App 脚手架、图标和部署流水线

**Files:**
- Create: `app/package.json`（npm 生成）、`app/vite.config.js`、`app/index.html`、`app/src/main.js`、`app/src/App.vue`、`app/src/router.js`、`app/src/style.css`、`app/src/views/*.vue`（占位）、`scripts/make_icons.py`、`app/public/*.png`、`.github/workflows/deploy.yml`、`app/tests/smoke.test.js`

- [ ] **Step 1: 初始化依赖**

```bash
mkdir -p app && cd app && npm init -y >/dev/null
export npm_config_cache=$TMPDIR/npm-cache
npm i vue vue-router pinia idb fflate pinyin-pro
npm i -D vite @vitejs/plugin-vue vite-plugin-pwa vitest fake-indexeddb
```
如果 vite-plugin-pwa 的 peer 依赖和最新 vite 冲突，把 vite 降到它支持的最高主版本（`npm i -D vite@<major>`），不要用 `--force`。

然后改 `app/package.json`：加上 `"type": "module"`、`"private": true`，scripts 改成：

```json
"scripts": { "dev": "vite --host", "build": "vite build", "preview": "vite preview --host", "test": "vitest run" }
```

- [ ] **Step 2: 写配置和入口**

`app/vite.config.js`：

```js
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  plugins: [
    vue(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png'],
      manifest: {
        name: '337晨读',
        short_name: '晨读',
        lang: 'zh-CN',
        display: 'standalone',
        orientation: 'any',
        start_url: './',
        scope: './',
        background_color: '#FFF7E8',
        theme_color: '#FC8B17',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
    }),
  ],
  test: { environment: 'node' },
})
```

`app/index.html`：

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="default" />
    <meta name="apple-mobile-web-app-title" content="晨读" />
    <link rel="apple-touch-icon" href="./apple-touch-icon.png" />
    <title>337晨读</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>
```

`app/src/router.js`：

```js
import { createRouter, createWebHashHistory } from 'vue-router'
import Home from './views/Home.vue'
import DayList from './views/DayList.vue'
import Reader from './views/Reader.vue'
import Settings from './views/Settings.vue'
import Recordings from './views/Recordings.vue'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: Home },
    { path: '/day/:subject', component: DayList, props: true },
    {
      path: '/read/:subject/:index',
      component: Reader,
      props: (r) => ({ subject: r.params.subject, index: Number(r.params.index) }),
    },
    { path: '/settings', component: Settings },
    { path: '/recordings', component: Recordings },
  ],
})
```

`app/src/main.js`：

```js
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { registerSW } from 'virtual:pwa-register'
import App from './App.vue'
import { router } from './router.js'
import './style.css'

registerSW({ immediate: true })
createApp(App).use(createPinia()).use(router).mount('#app')
```

`app/src/App.vue`（Task 9 再接 store，这里先只放路由）：

```vue
<template>
  <RouterView />
</template>
```

五个页面先放占位，每个文件内容都是：

```vue
<template><main class="page"><h1>首页</h1></main></template>
```

文件是 `app/src/views/Home.vue`、`DayList.vue`、`Reader.vue`、`Settings.vue`、`Recordings.vue`，`<h1>` 分别写"首页""今日清单""朗读""设置""录音"。这些占位在 Task 10–13 会整个替换掉。

`app/src/style.css`：

```css
:root {
  --bg: #fff7e8;
  --card: #ffffff;
  --accent: #fc8b17;
  --accent-soft: #feeac5;
  --text: #2b2118;
  --muted: #8a7a6a;
  --ok: #3aa55d;
  font-family: -apple-system, 'PingFang SC', 'Helvetica Neue', sans-serif;
  color: var(--text);
  background: var(--bg);
  -webkit-tap-highlight-color: transparent;
  -webkit-user-select: none;
  user-select: none;
}
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
button { font: inherit; border: none; border-radius: 20px; background: var(--card); color: var(--text); padding: 16px 24px; min-height: 64px; font-size: 24px; box-shadow: 0 2px 6px rgba(0,0,0,.08); }
button.primary { background: var(--accent); color: #fff; }
button:disabled { opacity: .4; }
.page { padding: 24px 32px; max-width: 1180px; margin: 0 auto; }
.topbar { display: flex; align-items: center; gap: 16px; margin-bottom: 24px; }
.topbar h1 { flex: 1; margin: 0; font-size: 32px; }
.card { background: var(--card); border-radius: 28px; padding: 28px; box-shadow: 0 4px 14px rgba(0,0,0,.06); }
.muted { color: var(--muted); }
```

- [ ] **Step 3: 生成图标**

`scripts/make_icons.py`：

```python
#!/usr/bin/env python3
"""Draw simple PWA icons (orange square, white sun) as PNG using only the stdlib."""
import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "app" / "public"
ORANGE, WHITE = (252, 139, 23), (255, 255, 255)


def png(size):
    c, r = size / 2, size * 0.28
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            d2 = (x - c + .5) ** 2 + (y - c + .5) ** 2
            row += bytes(WHITE if d2 <= r * r else ORANGE)
        rows.append(bytes(row))
    raw = zlib.compress(b"".join(rows), 9)

    def chunk(t, data):
        return struct.pack(">I", len(data)) + t + data + struct.pack(">I", zlib.crc32(t + data) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", raw) + chunk(b"IEND", b""))


OUT.mkdir(parents=True, exist_ok=True)
for name, size in [("icon-192.png", 192), ("icon-512.png", 512), ("apple-touch-icon.png", 180)]:
    (OUT / name).write_bytes(png(size))
```

Run: `python3 scripts/make_icons.py && file app/public/*.png`
Expected: 三个文件都是 `PNG image data`，尺寸分别为 180、192、512。

- [ ] **Step 4: 冒烟测试**

`app/tests/smoke.test.js`：

```js
import { test, expect } from 'vitest'

test('vitest runs', () => {
  expect(1 + 1).toBe(2)
})
```

Run: `cd app && npm test && npm run build`
Expected: 测试 1 passed；build 成功，`dist/` 里有 `manifest.webmanifest` 和 `sw.js`。

- [ ] **Step 5: 部署流水线**

`.github/workflows/deploy.yml`：

```yaml
name: deploy
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
concurrency:
  group: pages
  cancel-in-progress: true
jobs:
  build:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: app
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
          cache-dependency-path: app/package-lock.json
      - run: npm ci
      - run: npm test
      - run: npm run build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: app/dist
  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

- [ ] **Step 6: 提交**

确认 `.gitignore` 里有 `node_modules/`、`dist-packs/`、`data/`，然后：

```bash
git add app scripts/make_icons.py .github .gitignore
git status --short | grep -E 'data/|dist-packs|node_modules' && echo "STOP: 不该提交的文件" || true
git commit -m "chore: scaffold Vue PWA app, icons and Pages workflow"
```

---

### Task 3: IndexedDB schema

**Files:**
- Create: `app/src/lib/db.js`
- Test: `app/tests/db.test.js`

- [ ] **Step 1: 写失败测试**

`app/tests/db.test.js`：

```js
import { test, expect, beforeEach } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { getDB, resetDB } from '../src/lib/db.js'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  resetDB()
})

test('creates all stores', async () => {
  const db = await getDB()
  expect([...db.objectStoreNames].sort()).toEqual(
    ['audio', 'checkins', 'packs', 'pieces', 'plans', 'progress', 'recordings', 'settings'],
  )
})

test('recordings auto-increment and date index', async () => {
  const db = await getDB()
  const id = await db.add('recordings', { date: '2026-11-18', pieceId: 'cn-1' })
  expect(id).toBe(1)
  expect(await db.getAllFromIndex('recordings', 'date', '2026-11-18')).toHaveLength(1)
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd app && npx vitest run tests/db.test.js`
Expected: FAIL，找不到 `../src/lib/db.js`

- [ ] **Step 3: 实现**

`app/src/lib/db.js`：

```js
import { openDB } from 'idb'

let dbPromise

export function getDB() {
  dbPromise ??= openDB('chendu', 1, {
    upgrade(db) {
      db.createObjectStore('packs', { keyPath: 'id' })
      db.createObjectStore('plans', { keyPath: 'id' })
      db.createObjectStore('pieces', { keyPath: 'id' })
      db.createObjectStore('audio') // key: path inside the pack
      db.createObjectStore('progress', { keyPath: 'subject' })
      db.createObjectStore('checkins', { keyPath: 'date' })
      const rec = db.createObjectStore('recordings', { keyPath: 'id', autoIncrement: true })
      rec.createIndex('date', 'date')
      db.createObjectStore('settings')
    },
  })
  return dbPromise
}

// Tests swap in a fresh fake indexedDB and need a new connection.
export function resetDB() {
  dbPromise = undefined
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd app && npx vitest run tests/db.test.js`
Expected: 2 passed

- [ ] **Step 5: 提交**

```bash
git add app/src/lib/db.js app/tests/db.test.js
git commit -m "feat: IndexedDB schema"
```

---

### Task 4: 进度推进逻辑

**Files:**
- Create: `app/src/lib/progress.js`
- Test: `app/tests/progress.test.js`

计划的结构是 `plan.weeks[].days[].items[{pieceId, times}]`。进度的结构是 `{ subject, planId, week, day, done: {[itemIndex]: count}, finished }`。

- [ ] **Step 1: 写失败测试**

`app/tests/progress.test.js`：

```js
import { test, expect } from 'vitest'
import { dayItems, nextPosition, newProgress, recordRead, dayStatus } from '../src/lib/progress.js'

const plan = {
  id: 'cn-7',
  weeks: [
    { week: 1, days: [
      { day: 1, items: [{ pieceId: 'a', times: 2 }, { pieceId: 'b', times: 1 }] },
      { day: 2, items: [{ pieceId: 'a', times: 1 }] },
    ] },
    { week: 2, days: [{ day: 1, items: [{ pieceId: 'c', times: 1 }] }] },
  ],
}

test('newProgress starts at first day', () => {
  expect(newProgress('cn', plan)).toEqual({ subject: 'cn', planId: 'cn-7', week: 1, day: 1, done: {}, finished: false })
})

test('dayItems', () => {
  expect(dayItems(plan, 1, 2)).toEqual([{ pieceId: 'a', times: 1 }])
  expect(dayItems(plan, 9, 9)).toEqual([])
})

test('nextPosition within week, across weeks, at end', () => {
  expect(nextPosition(plan, 1, 1)).toEqual({ week: 1, day: 2 })
  expect(nextPosition(plan, 1, 2)).toEqual({ week: 2, day: 1 })
  expect(nextPosition(plan, 2, 1)).toBeNull()
})

test('recordRead counts reads and caps at times', () => {
  let p = newProgress('cn', plan)
  let r = recordRead(p, plan, 0)
  expect(r).toEqual({ progress: { ...p, done: { 0: 1 } }, dayComplete: false })
  r = recordRead(r.progress, plan, 0)
  r = recordRead(r.progress, plan, 0)
  expect(r.progress.done[0]).toBe(2)
  expect(r.dayComplete).toBe(false)
})

test('completing the day advances and resets done', () => {
  let p = newProgress('cn', plan)
  p = recordRead(p, plan, 0).progress
  p = recordRead(p, plan, 0).progress
  const r = recordRead(p, plan, 1)
  expect(r.dayComplete).toBe(true)
  expect(r.progress).toMatchObject({ week: 1, day: 2, done: {}, finished: false })
})

test('completing the last day marks finished', () => {
  const p = { ...newProgress('cn', plan), week: 2, day: 1 }
  const r = recordRead(p, plan, 0)
  expect(r.dayComplete).toBe(true)
  expect(r.progress).toMatchObject({ week: 2, day: 1, finished: true })
})

test('reads after finished are ignored', () => {
  const p = { ...newProgress('cn', plan), week: 2, day: 1, finished: true }
  expect(recordRead(p, plan, 0)).toEqual({ progress: p, dayComplete: false })
})

test('dayStatus counts completed items', () => {
  const p = { ...newProgress('cn', plan), done: { 0: 2 } }
  expect(dayStatus(p, plan)).toEqual({ total: 2, completed: 1 })
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd app && npx vitest run tests/progress.test.js`
Expected: FAIL，模块不存在

- [ ] **Step 3: 实现**

`app/src/lib/progress.js`：

```js
export function dayItems(plan, week, day) {
  const w = plan.weeks.find((w) => w.week === week)
  return w?.days.find((d) => d.day === day)?.items ?? []
}

export function nextPosition(plan, week, day) {
  const wi = plan.weeks.findIndex((w) => w.week === week)
  const days = plan.weeks[wi].days
  const di = days.findIndex((d) => d.day === day)
  if (di < days.length - 1) return { week, day: days[di + 1].day }
  const nextWeek = plan.weeks[wi + 1]
  return nextWeek ? { week: nextWeek.week, day: nextWeek.days[0].day } : null
}

export function newProgress(subject, plan) {
  return { subject, planId: plan.id, week: plan.weeks[0].week, day: plan.weeks[0].days[0].day, done: {}, finished: false }
}

// Returns a new progress object; when the day's items are all read enough
// times it moves to the next day (or marks the plan finished).
export function recordRead(progress, plan, index) {
  const items = dayItems(plan, progress.week, progress.day)
  const item = items[index]
  if (!item || progress.finished) return { progress, dayComplete: false }
  const done = { ...progress.done, [index]: Math.min((progress.done[index] ?? 0) + 1, item.times) }
  const complete = items.every((it, i) => (done[i] ?? 0) >= it.times)
  if (!complete) return { progress: { ...progress, done }, dayComplete: false }
  const next = nextPosition(plan, progress.week, progress.day)
  if (!next) return { progress: { ...progress, done, finished: true }, dayComplete: true }
  return { progress: { ...progress, ...next, done: {} }, dayComplete: true }
}

export function dayStatus(progress, plan) {
  const items = dayItems(plan, progress.week, progress.day)
  return { total: items.length, completed: items.filter((it, i) => (progress.done[i] ?? 0) >= it.times).length }
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd app && npx vitest run tests/progress.test.js`
Expected: 8 passed

- [ ] **Step 5: 提交**

```bash
git add app/src/lib/progress.js app/tests/progress.test.js
git commit -m "feat: completion-based 337 progress logic"
```

---

### Task 5: 打卡、分科连续天数、星星

**Files:**
- Create: `app/src/lib/streak.js`
- Test: `app/tests/streak.test.js`

打卡记录的结构：`checkins` 是 `{ [date]: { date, cn, en, star } }`，date 用本地时间的 `YYYY-MM-DD`。

- [ ] **Step 1: 写失败测试**

`app/tests/streak.test.js`：

```js
import { test, expect } from 'vitest'
import { dateKey, addDays, markCheckin, streak, starCount } from '../src/lib/streak.js'

test('dateKey uses local date', () => {
  expect(dateKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
})

test('addDays crosses month and year', () => {
  expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
})

test('markCheckin sets subject and star only when both done', () => {
  const a = markCheckin(undefined, '2026-11-18', 'cn')
  expect(a).toEqual({ date: '2026-11-18', cn: true, en: false, star: false })
  expect(markCheckin(a, '2026-11-18', 'en')).toEqual({ date: '2026-11-18', cn: true, en: true, star: true })
})

const c = (date, cn, en) => ({ date, cn, en, star: cn && en })
const checkins = Object.fromEntries([
  c('2026-11-14', true, false),
  c('2026-11-15', true, true),
  c('2026-11-16', true, true),
  c('2026-11-17', true, false),
].map((e) => [e.date, e]))

test('streak counts per subject back from yesterday when today not done', () => {
  expect(streak(checkins, 'cn', '2026-11-18')).toBe(4)
  expect(streak(checkins, 'en', '2026-11-18')).toBe(0)
  expect(streak(checkins, 'en', '2026-11-17')).toBe(2)
})

test('streak includes today when done', () => {
  const withToday = { ...checkins, '2026-11-18': c('2026-11-18', true, false) }
  expect(streak(withToday, 'cn', '2026-11-18')).toBe(5)
})

test('starCount', () => {
  expect(starCount(checkins)).toBe(2)
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd app && npx vitest run tests/streak.test.js`
Expected: FAIL，模块不存在

- [ ] **Step 3: 实现**

`app/src/lib/streak.js`：

```js
const pad = (n) => String(n).padStart(2, '0')

export function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number)
  return dateKey(new Date(y, m - 1, d + n))
}

export function markCheckin(entry, date, subject) {
  const e = { date, cn: false, en: false, ...entry, [subject]: true }
  e.star = e.cn && e.en
  return e
}

export function streak(checkins, subject, today) {
  let day = checkins[today]?.[subject] ? today : addDays(today, -1)
  let n = 0
  while (checkins[day]?.[subject]) {
    n++
    day = addDays(day, -1)
  }
  return n
}

export function starCount(checkins) {
  return Object.values(checkins).filter((e) => e.star).length
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd app && npx vitest run tests/streak.test.js`
Expected: 6 passed

- [ ] **Step 5: 提交**

```bash
git add app/src/lib/streak.js app/tests/streak.test.js
git commit -m "feat: check-ins, per-subject streaks and stars"
```

---

### Task 6: 篇目行处理和高亮时间估算

**Files:**
- Create: `app/src/lib/piece.js`、`app/src/lib/highlight.js`
- Test: `app/tests/piece.test.js`、`app/tests/highlight.test.js`

- [ ] **Step 1: 写失败测试**

`app/tests/piece.test.js`：

```js
import { test, expect } from 'vitest'
import { lineText, lineChars } from '../src/lib/piece.js'

test('lineText for curated, text and english lines', () => {
  expect(lineText({ chars: [{ c: '鹅', p: 'é' }, { c: '，', p: '' }] })).toBe('鹅，')
  expect(lineText({ text: 'Apple red.' })).toBe('Apple red.')
})

test('lineChars keeps curated pinyin', () => {
  const chars = [{ c: '曲', p: 'qū' }]
  expect(lineChars({ chars })).toBe(chars)
})

test('lineChars generates pinyin for text-only lines', () => {
  expect(lineChars({ text: '白毛浮绿水。' })).toEqual([
    { c: '白', p: 'bái' }, { c: '毛', p: 'máo' }, { c: '浮', p: 'fú' },
    { c: '绿', p: 'lǜ' }, { c: '水', p: 'shuǐ' }, { c: '。', p: '' },
  ])
})
```

`app/tests/highlight.test.js`：

```js
import { test, expect } from 'vitest'
import { countChars, estimateTimings, activeIndex } from '../src/lib/highlight.js'

test('countChars ignores punctuation and spaces', () => {
  expect(countChars('鹅，鹅，鹅，曲项向天歌。')).toBe(8)
  expect(countChars('“我是春天。”')).toBe(4)
  expect(countChars('Hi, you!')).toBe(5)
})

test('estimateTimings splits duration by char count after a lead-in', () => {
  const t = estimateTimings([4, 4], 10, 2)
  expect(t).toEqual([{ start: 2, end: 6 }, { start: 6, end: 10 }])
})

test('estimateTimings with no duration returns zero ranges', () => {
  expect(estimateTimings([3], 0)).toEqual([{ start: 0, end: 0 }])
})

test('activeIndex', () => {
  const t = [{ start: 2, end: 6 }, { start: 6, end: 10 }]
  expect(activeIndex(t, 1)).toBe(-1)
  expect(activeIndex(t, 2)).toBe(0)
  expect(activeIndex(t, 6.5)).toBe(1)
  expect(activeIndex(t, 10)).toBe(-1)
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd app && npx vitest run tests/piece.test.js tests/highlight.test.js`
Expected: FAIL，模块不存在

- [ ] **Step 3: 实现**

`app/src/lib/piece.js`：

```js
import { pinyin } from 'pinyin-pro'

export function lineText(line) {
  return line.chars ? line.chars.map((ch) => ch.c).join('') : line.text
}

// Curated packs carry per-char pinyin; text-only packs get it generated here.
export function lineChars(line) {
  if (line.chars) return line.chars
  return pinyin(line.text, { type: 'all' }).map((x) => ({ c: x.origin, p: x.isZh ? x.pinyin : '' }))
}
```

`app/src/lib/highlight.js`：

```js
const SKIP = /[\p{P}\p{S}\s]/u

export function countChars(text) {
  let n = 0
  for (const ch of text) if (!SKIP.test(ch)) n++
  return n
}

// `lead` is the char count read before the first line (title, author).
export function estimateTimings(counts, duration, lead = 0) {
  const total = lead + counts.reduce((a, b) => a + b, 0)
  if (!total || !duration) return counts.map(() => ({ start: 0, end: 0 }))
  let t = (duration * lead) / total
  return counts.map((c) => {
    const start = t
    t += (duration * c) / total
    return { start, end: t }
  })
}

export function activeIndex(timings, time) {
  return timings.findIndex((x) => time >= x.start && time < x.end)
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd app && npx vitest run tests/piece.test.js tests/highlight.test.js`
Expected: 7 passed。如果 `lineChars` 那条因为 pinyin-pro 的某个读音不同而失败，按实际输出修正**测试期望**（这些字都是单音字，正常不会不同）。

- [ ] **Step 5: 提交**

```bash
git add app/src/lib/piece.js app/src/lib/highlight.js app/tests/piece.test.js app/tests/highlight.test.js
git commit -m "feat: line helpers and read-along timing estimate"
```

---

### Task 7: 内容包导入

**Files:**
- Create: `app/src/lib/pack.js`
- Test: `app/tests/pack.test.js`

- [ ] **Step 1: 写失败测试**

`app/tests/pack.test.js`：

```js
import { test, expect, beforeEach } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { zipSync, strToU8 } from 'fflate'
import { getDB, resetDB } from '../src/lib/db.js'
import { validatePack, importPack } from '../src/lib/pack.js'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  resetDB()
})

const manifest = { id: 'g1', version: 1, title: 't', plans: ['cn-7'] }
const plan = { id: 'cn-7', subject: 'cn', title: '一年级上', order: 0,
  weeks: [{ week: 1, days: [{ day: 1, items: [{ pieceId: 'cn-1', times: 2 }] }] }] }
const piece = { id: 'cn-1', subject: 'cn', title: '咏鹅', lines: [{ chars: [{ c: '鹅', p: 'é' }] }], audio: 'audio/a.mp3' }

function zip(files) {
  const entries = {}
  for (const [name, v] of Object.entries(files)) {
    entries[name] = typeof v === 'string' ? strToU8(v) : [v, { level: 0 }]
  }
  return new Blob([zipSync(entries)])
}

const good = () => zip({
  'manifest.json': JSON.stringify(manifest),
  'plans/cn-7.json': JSON.stringify(plan),
  'pieces/cn-1.json': JSON.stringify(piece),
  'audio/a.mp3': new Uint8Array(1000).fill(1),
})

test('validatePack accepts a consistent pack', () => {
  expect(() => validatePack(manifest, { 'cn-7': plan }, { 'cn-1': piece }, new Set(['audio/a.mp3']))).not.toThrow()
})

test('validatePack rejects missing piece and missing audio', () => {
  expect(() => validatePack(manifest, { 'cn-7': plan }, {}, new Set(['audio/a.mp3']))).toThrow(/cn-1/)
  expect(() => validatePack(manifest, { 'cn-7': plan }, { 'cn-1': piece }, new Set())).toThrow(/audio\/a.mp3/)
  expect(() => validatePack({ id: 'x' }, {}, {}, new Set())).toThrow(/manifest/)
})

test('importPack writes everything', async () => {
  const statuses = []
  const m = await importPack(good(), (s) => statuses.push(s))
  expect(m.id).toBe('g1')
  const db = await getDB()
  expect(await db.get('plans', 'cn-7')).toEqual(plan)
  expect(await db.get('pieces', 'cn-1')).toEqual(piece)
  const blob = await db.get('audio', 'audio/a.mp3')
  expect(blob.size).toBe(1000)
  expect(blob.type).toBe('audio/mpeg')
  expect(await db.get('packs', 'g1')).toEqual(manifest)
  expect(statuses.length).toBeGreaterThan(0)
})

test('importPack rolls back audio on invalid pack', async () => {
  const bad = zip({
    'manifest.json': JSON.stringify(manifest),
    'plans/cn-7.json': JSON.stringify(plan),
    'audio/a.mp3': new Uint8Array(10),
  })
  await expect(importPack(bad)).rejects.toThrow(/cn-1/)
  const db = await getDB()
  expect(await db.count('audio')).toBe(0)
  expect(await db.count('plans')).toBe(0)
})

test('re-import keeps progress', async () => {
  await importPack(good())
  const db = await getDB()
  await db.put('progress', { subject: 'cn', planId: 'cn-7', week: 1, day: 1, done: { 0: 1 }, finished: false })
  await importPack(good())
  expect((await db.get('progress', 'cn')).done).toEqual({ 0: 1 })
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd app && npx vitest run tests/pack.test.js`
Expected: FAIL，模块不存在

- [ ] **Step 3: 实现**

`app/src/lib/pack.js`：

```js
import { Unzip, UnzipInflate, UnzipPassThrough } from 'fflate'
import { getDB } from './db.js'

// Streams a zip Blob, calling `onEntry(name, Blob)` one file at a time so a
// few-hundred-MB pack never sits in memory at once.
async function readZip(blob, onEntry) {
  const queue = []
  const unzip = new Unzip((file) => {
    const chunks = []
    file.ondata = (err, chunk, final) => {
      if (err) throw err
      chunks.push(chunk)
      if (final) queue.push({ name: file.name, data: new Blob(chunks) })
    }
    file.start()
  })
  unzip.register(UnzipInflate)
  unzip.register(UnzipPassThrough)
  const reader = blob.stream().getReader()
  for (;;) {
    const { done, value } = await reader.read()
    unzip.push(done ? new Uint8Array(0) : value, done)
    while (queue.length) {
      const e = queue.shift()
      if (!e.name.endsWith('/')) await onEntry(e.name, e.data)
    }
    if (done) return
  }
}

export function validatePack(manifest, plans, pieces, audioPaths) {
  if (!manifest?.id || !Array.isArray(manifest.plans)) throw new Error('manifest.json 缺失或格式错误')
  for (const planId of manifest.plans) {
    const plan = plans[planId]
    if (!plan) throw new Error(`缺少计划 ${planId}`)
    if (!['cn', 'en'].includes(plan.subject) || !plan.weeks?.length) throw new Error(`计划 ${planId} 格式错误`)
    for (const w of plan.weeks)
      for (const d of w.days)
        for (const it of d.items) {
          if (!pieces[it.pieceId]) throw new Error(`计划 ${planId} 引用了不存在的篇目 ${it.pieceId}`)
          if (!(it.times >= 1)) throw new Error(`计划 ${planId} 的遍数错误`)
        }
  }
  for (const piece of Object.values(pieces)) {
    const paths = [piece.audio, ...piece.lines.map((l) => l.audio)].filter(Boolean)
    for (const p of paths) if (!audioPaths.has(p)) throw new Error(`篇目 ${piece.id} 缺少音频 ${p}`)
  }
}

export async function importPack(file, onStatus = () => {}) {
  const db = await getDB()
  const json = {}
  const written = []
  try {
    onStatus('读取中…')
    await readZip(file, async (name, data) => {
      if (name.endsWith('.json')) {
        json[name] = JSON.parse(await data.text())
      } else if (name.startsWith('audio/')) {
        await db.put('audio', new Blob([data], { type: 'audio/mpeg' }), name)
        written.push(name)
        onStatus(`写入音频 ${written.length} 个`)
      }
    })
    const pick = (prefix) =>
      Object.fromEntries(Object.entries(json).filter(([n]) => n.startsWith(prefix)).map(([, v]) => [v.id, v]))
    const manifest = json['manifest.json']
    const plans = pick('plans/')
    const pieces = pick('pieces/')
    validatePack(manifest, plans, pieces, new Set(written))
    onStatus('保存篇目…')
    const tx = db.transaction(['packs', 'plans', 'pieces'], 'readwrite')
    tx.objectStore('packs').put(manifest)
    for (const p of Object.values(plans)) tx.objectStore('plans').put(p)
    for (const p of Object.values(pieces)) tx.objectStore('pieces').put(p)
    await tx.done
    await navigator.storage?.persist?.()
    onStatus('完成')
    return manifest
  } catch (e) {
    const tx = db.transaction('audio', 'readwrite')
    for (const name of written) tx.store.delete(name)
    await tx.done
    throw e
  }
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd app && npx vitest run tests/pack.test.js`
Expected: 5 passed

- [ ] **Step 5: 提交**

```bash
git add app/src/lib/pack.js app/tests/pack.test.js
git commit -m "feat: streaming content pack import with validation and rollback"
```

---

### Task 8: 录音存储和录音器

**Files:**
- Create: `app/src/lib/recordings.js`、`app/src/lib/recorder.js`
- Test: `app/tests/recordings.test.js`

- [ ] **Step 1: 写失败测试**

`app/tests/recordings.test.js`：

```js
import { test, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto' // provides global IDBKeyRange
import { IDBFactory } from 'fake-indexeddb'
import { resetDB } from '../src/lib/db.js'
import {
  saveRecording, listRecordings, deleteRecording, deleteMonth, groupByDate, totalBytes,
} from '../src/lib/recordings.js'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  resetDB()
})

const rec = (date, pieceId, size = 10) => ({
  date, subject: 'cn', pieceId, round: 1, durationSec: 5, blob: new Blob([new Uint8Array(size)]),
})

test('save, list newest first, delete', async () => {
  const a = await saveRecording(rec('2026-11-17', 'cn-1'))
  await saveRecording(rec('2026-11-18', 'cn-2'))
  let all = await listRecordings()
  expect(all.map((r) => r.pieceId)).toEqual(['cn-2', 'cn-1'])
  await deleteRecording(a)
  all = await listRecordings()
  expect(all).toHaveLength(1)
})

test('deleteMonth removes only that month', async () => {
  await saveRecording(rec('2026-10-31', 'a'))
  await saveRecording(rec('2026-11-01', 'b'))
  await saveRecording(rec('2026-11-30', 'c'))
  expect(await deleteMonth('2026-11')).toBe(2)
  expect((await listRecordings()).map((r) => r.pieceId)).toEqual(['a'])
})

test('groupByDate and totalBytes', () => {
  const list = [
    { id: 3, date: '2026-11-18', blob: { size: 5 } },
    { id: 2, date: '2026-11-18', blob: { size: 5 } },
    { id: 1, date: '2026-11-17', blob: { size: 10 } },
  ]
  expect(groupByDate(list).map((g) => [g.date, g.items.length])).toEqual([['2026-11-18', 2], ['2026-11-17', 1]])
  expect(totalBytes(list)).toBe(20)
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd app && npx vitest run tests/recordings.test.js`
Expected: FAIL，模块不存在

- [ ] **Step 3: 实现**

`app/src/lib/recordings.js`：

```js
import { getDB } from './db.js'

export async function saveRecording(rec) {
  return (await getDB()).add('recordings', rec)
}

export async function listRecordings() {
  return (await (await getDB()).getAll('recordings')).sort((a, b) => b.id - a.id)
}

export async function deleteRecording(id) {
  await (await getDB()).delete('recordings', id)
}

// month: 'YYYY-MM'. Returns how many recordings were deleted.
export async function deleteMonth(month) {
  const db = await getDB()
  const range = IDBKeyRange.bound(`${month}-01`, `${month}-31`)
  const keys = await db.getAllKeysFromIndex('recordings', 'date', range)
  const tx = db.transaction('recordings', 'readwrite')
  for (const k of keys) tx.store.delete(k)
  await tx.done
  return keys.length
}

export function groupByDate(list) {
  const groups = []
  for (const r of list) {
    const last = groups.at(-1)
    if (last?.date === r.date) last.items.push(r)
    else groups.push({ date: r.date, items: [r] })
  }
  return groups
}

export function totalBytes(list) {
  return list.reduce((sum, r) => sum + r.blob.size, 0)
}
```

`app/src/lib/recorder.js`（浏览器 API，在 iPad 上手动验收）：

```js
export function recorderSupported() {
  return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
}

// Resolves to a handle whose stop() resolves to { blob, durationSec }.
// Rejects (NotAllowedError) if the microphone permission is denied.
export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const mimeType = ['audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t))
  const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
  const chunks = []
  const started = Date.now()
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  rec.start()
  return {
    stop: () =>
      new Promise((resolve) => {
        rec.onstop = () => {
          stream.getTracks().forEach((t) => t.stop())
          resolve({
            blob: new Blob(chunks, { type: rec.mimeType }),
            durationSec: Math.max(1, Math.round((Date.now() - started) / 1000)),
          })
        }
        rec.stop()
      }),
  }
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd app && npx vitest run tests/recordings.test.js`
Expected: 3 passed

- [ ] **Step 5: 提交**

```bash
git add app/src/lib/recordings.js app/src/lib/recorder.js app/tests/recordings.test.js
git commit -m "feat: recording storage and MediaRecorder wrapper"
```

---

### Task 9: 范读播放器和 Pinia store

**Files:**
- Create: `app/src/lib/player.js`、`app/src/stores/app.js`
- Modify: `app/src/App.vue`
- Test: `app/tests/store.test.js`

- [ ] **Step 1: 写 store 的失败测试**

`app/tests/store.test.js`：

```js
import { test, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { setActivePinia, createPinia } from 'pinia'
import { getDB, resetDB } from '../src/lib/db.js'
import { useAppStore } from '../src/stores/app.js'
import { dateKey } from '../src/lib/streak.js'

const plan = (id, subject, order) => ({
  id, subject, title: id, order,
  weeks: [{ week: 1, days: [
    { day: 1, items: [{ pieceId: 'p1', times: 1 }, { pieceId: 'p2', times: 1 }] },
    { day: 2, items: [{ pieceId: 'p1', times: 1 }] },
  ] }],
})

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory()
  resetDB()
  setActivePinia(createPinia())
  const db = await getDB()
  await db.put('plans', plan('cn-31', 'cn', 1))
  await db.put('plans', plan('cn-7', 'cn', 0))
  await db.put('plans', plan('en-1', 'en', 1))
})

test('load creates default progress on the first plan of each subject', async () => {
  const s = useAppStore()
  await s.load()
  expect(s.progress.cn).toMatchObject({ planId: 'cn-7', week: 1, day: 1 })
  expect(s.progress.en).toMatchObject({ planId: 'en-1' })
  expect(s.plansFor('cn').map((p) => p.id)).toEqual(['cn-7', 'cn-31'])
  expect(s.settings.pinyin).toBe(true)
})

test('read completes the day, checks in, and persists', async () => {
  const s = useAppStore()
  await s.load()
  expect(await s.read('cn', 0)).toEqual({ dayComplete: false, finished: false })
  expect(await s.read('cn', 1)).toEqual({ dayComplete: true, finished: false })
  const today = dateKey()
  expect(s.checkins[today]).toEqual({ date: today, cn: true, en: false, star: false })
  expect(s.streakOf('cn')).toBe(1)
  expect(s.progress.cn).toMatchObject({ week: 1, day: 2, done: {} })

  setActivePinia(createPinia())
  const again = useAppStore()
  await again.load()
  expect(again.progress.cn).toMatchObject({ week: 1, day: 2 })
  expect(again.checkins[today].cn).toBe(true)
})

test('setPlan with position, backup round-trip', async () => {
  const s = useAppStore()
  await s.load()
  await s.setPlan('cn', 'cn-31', 1, 2)
  expect(s.progress.cn).toMatchObject({ planId: 'cn-31', week: 1, day: 2 })
  await s.setSetting('pinyin', false)
  const backup = s.exportBackup()
  await s.importBackup({ ...backup, progress: [], checkins: [] })
  expect(s.progress.cn).toMatchObject({ planId: 'cn-7' })
  await s.importBackup(backup)
  expect(s.progress.cn).toMatchObject({ planId: 'cn-31', day: 2 })
  expect(s.settings.pinyin).toBe(false)
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd app && npx vitest run tests/store.test.js`
Expected: FAIL，模块不存在

- [ ] **Step 3: 实现 store**

`app/src/stores/app.js`：

```js
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getDB } from '../lib/db.js'
import { newProgress, recordRead, dayItems } from '../lib/progress.js'
import { dateKey, markCheckin, streak, starCount } from '../lib/streak.js'

// Reactive proxies can't be structured-cloned into IndexedDB.
const plain = (o) => JSON.parse(JSON.stringify(o))
const SUBJECTS = ['cn', 'en']

export const useAppStore = defineStore('app', () => {
  const plans = ref({})
  const progress = ref({})
  const checkins = ref({})
  const settings = ref({ pinyin: true })
  const loaded = ref(false)
  const pieceCache = new Map()

  async function load() {
    const db = await getDB()
    plans.value = Object.fromEntries((await db.getAll('plans')).map((p) => [p.id, p]))
    progress.value = Object.fromEntries((await db.getAll('progress')).map((p) => [p.subject, p]))
    checkins.value = Object.fromEntries((await db.getAll('checkins')).map((c) => [c.date, c]))
    settings.value = { pinyin: true, ...((await db.get('settings', 'app')) ?? {}) }
    pieceCache.clear()
    for (const subject of SUBJECTS) {
      const p = progress.value[subject]
      // Reset when the plan is gone or a re-import changed its weeks so the
      // saved position no longer exists.
      if (!p || !plans.value[p.planId] || !dayItems(plans.value[p.planId], p.week, p.day).length) {
        const first = plansFor(subject)[0]
        if (first) await setPlan(subject, first.id)
      }
    }
    loaded.value = true
  }

  function plansFor(subject) {
    return Object.values(plans.value)
      .filter((p) => p.subject === subject)
      .sort((a, b) => a.order - b.order)
  }

  async function saveProgress(p) {
    progress.value[p.subject] = p
    await (await getDB()).put('progress', plain(p))
  }

  async function setPlan(subject, planId, week, day) {
    const p = newProgress(subject, plans.value[planId])
    if (week) Object.assign(p, { week, day })
    await saveProgress(p)
  }

  function todayItems(subject) {
    const p = progress.value[subject]
    return p ? dayItems(plans.value[p.planId], p.week, p.day) : []
  }

  async function getPiece(id) {
    if (!pieceCache.has(id)) pieceCache.set(id, await (await getDB()).get('pieces', id))
    return pieceCache.get(id)
  }

  async function read(subject, index) {
    const p = progress.value[subject]
    const { progress: next, dayComplete } = recordRead(plain(p), plans.value[p.planId], index)
    await saveProgress(next)
    if (dayComplete) {
      const today = dateKey()
      const entry = markCheckin(checkins.value[today], today, subject)
      checkins.value[today] = entry
      await (await getDB()).put('checkins', plain(entry))
    }
    return { dayComplete, finished: next.finished }
  }

  const streakOf = (subject) => streak(checkins.value, subject, dateKey())
  const stars = () => starCount(checkins.value)
  const todayEntry = () => checkins.value[dateKey()]

  async function setSetting(key, value) {
    settings.value[key] = value
    await (await getDB()).put('settings', plain(settings.value), 'app')
  }

  function exportBackup() {
    return plain({
      version: 1,
      progress: Object.values(progress.value),
      checkins: Object.values(checkins.value),
      settings: settings.value,
    })
  }

  async function importBackup(backup) {
    if (backup?.version !== 1) throw new Error('备份文件格式不对')
    const db = await getDB()
    const tx = db.transaction(['progress', 'checkins', 'settings'], 'readwrite')
    await tx.objectStore('progress').clear()
    await tx.objectStore('checkins').clear()
    for (const p of backup.progress) tx.objectStore('progress').put(p)
    for (const c of backup.checkins) tx.objectStore('checkins').put(c)
    tx.objectStore('settings').put(backup.settings ?? {}, 'app')
    await tx.done
    await load()
  }

  return {
    plans, progress, checkins, settings, loaded,
    load, plansFor, setPlan, todayItems, getPiece, read, streakOf, stars, todayEntry,
    setSetting, exportBackup, importBackup,
  }
})
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd app && npx vitest run tests/store.test.js`
Expected: 3 passed

- [ ] **Step 5: 实现播放器**（浏览器 API，在 iPad 上验收）

`app/src/lib/player.js`：

```js
import { getDB } from './db.js'
import { countChars, estimateTimings, activeIndex } from './highlight.js'
import { lineText } from './piece.js'

// Plays a piece's model reading. onLine(i) is called with the line being
// read (-1 when nothing is). Chinese uses one whole-piece audio with timing
// estimated from char counts; English plays per-line audio; anything without
// audio falls back to speechSynthesis line by line.
export function createPlayer() {
  let audio = null
  let urls = []
  let finish = null
  let token = 0

  function stop() {
    token++
    if (audio) audio.pause()
    audio = null
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
    finish?.()
    finish = null
    urls.forEach((u) => URL.revokeObjectURL(u))
    urls = []
  }

  async function urlFor(path) {
    if (!path) return null
    const blob = await (await getDB()).get('audio', path)
    if (!blob) return null
    const u = URL.createObjectURL(blob)
    urls.push(u)
    return u
  }

  function playUrl(u, onTime) {
    return new Promise((resolve) => {
      finish = resolve
      audio = new Audio(u)
      if (onTime) audio.ontimeupdate = () => onTime(audio.currentTime, audio.duration)
      audio.onended = resolve
      audio.onerror = resolve
      audio.play().catch(resolve)
    })
  }

  function speak(text, lang) {
    return new Promise((resolve) => {
      finish = resolve
      const u = new SpeechSynthesisUtterance(text)
      u.lang = lang
      u.rate = 0.8
      u.onend = resolve
      u.onerror = resolve
      speechSynthesis.speak(u)
    })
  }

  async function play(piece, onLine) {
    stop()
    const my = ++token
    const lang = piece.subject === 'cn' ? 'zh-CN' : 'en-US'
    const whole = piece.subject === 'cn' ? await urlFor(piece.audio) : null
    if (whole) {
      const counts = piece.lines.map((l) => countChars(lineText(l)))
      const lead = countChars(piece.title + (piece.author ?? ''))
      let timings = null
      await playUrl(whole, (t, d) => {
        if (!timings && Number.isFinite(d) && d > 0) timings = estimateTimings(counts, d, lead)
        if (timings && my === token) onLine(activeIndex(timings, t))
      })
    } else {
      for (let i = 0; i < piece.lines.length && my === token; i++) {
        onLine(i)
        const line = piece.lines[i]
        const u = await urlFor(line.audio)
        if (my !== token) break
        if (u) await playUrl(u)
        else await speak(lineText(line), lang)
      }
    }
    if (my === token) {
      onLine(-1)
      stop()
    }
  }

  // Plays a single Blob (a recording). Resolves when done or stopped.
  async function playBlob(blob) {
    stop()
    const u = URL.createObjectURL(blob)
    urls.push(u)
    await playUrl(u)
  }

  return { play, playBlob, stop }
}
```

- [ ] **Step 6: App 接上 store**

`app/src/App.vue` 替换为：

```vue
<script setup>
import { onMounted } from 'vue'
import { useAppStore } from './stores/app.js'

const store = useAppStore()
onMounted(() => store.load())
</script>

<template>
  <RouterView v-if="store.loaded" />
</template>
```

- [ ] **Step 7: 全量测试并提交**

Run: `cd app && npm test`
Expected: 全部 passed

```bash
git add app/src/lib/player.js app/src/stores/app.js app/src/App.vue app/tests/store.test.js
git commit -m "feat: app store and read-along player"
```

---

### Task 10: 公共组件、首页和今日清单

**Files:**
- Create: `app/src/components/LongPress.vue`、`app/src/components/PinyinLine.vue`
- Replace: `app/src/views/Home.vue`、`app/src/views/DayList.vue`

- [ ] **Step 1: LongPress**

`app/src/components/LongPress.vue`：

```vue
<script setup>
import { ref } from 'vue'

const props = defineProps({ ms: { type: Number, default: 2000 } })
const emit = defineEmits(['long'])
const pressing = ref(false)
let timer = null

function down() {
  pressing.value = true
  timer = setTimeout(() => {
    pressing.value = false
    emit('long')
  }, props.ms)
}
function up() {
  pressing.value = false
  clearTimeout(timer)
}
</script>

<template>
  <button class="long-press" :class="{ pressing }" :style="{ '--ms': ms + 'ms' }"
          @pointerdown="down" @pointerup="up" @pointerleave="up" @pointercancel="up" @contextmenu.prevent>
    <slot />
  </button>
</template>

<style scoped>
.long-press { position: relative; overflow: hidden; background: transparent; box-shadow: none; }
.long-press::after { content: ''; position: absolute; left: 0; bottom: 0; height: 4px; width: 0; background: var(--accent); }
.long-press.pressing::after { width: 100%; transition: width var(--ms) linear; }
</style>
```

- [ ] **Step 2: PinyinLine**

`app/src/components/PinyinLine.vue`：

```vue
<script setup>
import { computed } from 'vue'
import { lineChars } from '../lib/piece.js'

const props = defineProps({ line: Object, showPinyin: Boolean, active: Boolean })
const chars = computed(() => lineChars(props.line))
</script>

<template>
  <p class="cn-line" :class="{ active }">
    <ruby v-for="(ch, i) in chars" :key="i">{{ ch.c }}<rt>{{ showPinyin ? ch.p : '' }}</rt></ruby>
  </p>
</template>

<style scoped>
.cn-line { font-size: 44px; line-height: 1.9; margin: 6px 0; padding: 0 12px; border-radius: 16px; transition: background .2s; }
.cn-line.active { background: var(--accent-soft); }
ruby { margin: 0 2px; }
rt { font-size: 20px; color: var(--muted); font-family: 'Helvetica Neue', sans-serif; }
</style>
```

- [ ] **Step 3: 首页**

`app/src/views/Home.vue`：

```vue
<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useAppStore } from '../stores/app.js'
import { dayStatus } from '../lib/progress.js'
import LongPress from '../components/LongPress.vue'

const store = useAppStore()
const router = useRouter()
const NAMES = { cn: '语文', en: '英语' }

const cards = computed(() =>
  ['cn', 'en']
    .filter((s) => store.progress[s])
    .map((s) => {
      const p = store.progress[s]
      const plan = store.plans[p.planId]
      return {
        subject: s,
        name: NAMES[s],
        plan: plan.title,
        where: `第 ${p.week} 周 · 第 ${p.day} 天`,
        status: dayStatus(p, plan),
        finished: p.finished,
        doneToday: !!store.todayEntry()?.[s],
        streak: store.streakOf(s),
      }
    }),
)
</script>

<template>
  <main class="page">
    <div class="topbar">
      <h1>⭐ {{ store.stars() }}</h1>
      <LongPress @long="router.push('/settings')">⚙️</LongPress>
    </div>

    <div v-if="!cards.length" class="card empty">
      <p>还没有晨读内容</p>
      <p class="muted">请家长长按右上角 ⚙️ 两秒，进入设置导入内容包。</p>
    </div>

    <div class="cards">
      <div v-for="c in cards" :key="c.subject" class="card subject" :class="c.subject"
           @click="!c.finished && router.push(`/day/${c.subject}`)">
        <div class="name">{{ c.name }}</div>
        <div class="muted">{{ c.plan }}</div>
        <template v-if="c.finished">
          <div class="where">这一册读完啦 🎉</div>
          <div class="muted">请家长在设置里选下一册</div>
        </template>
        <template v-else>
          <div class="where">{{ c.where }}</div>
          <div class="count">{{ c.status.completed }} / {{ c.status.total }} 篇</div>
        </template>
        <div class="foot">
          <span>🔥 连续 {{ c.streak }} 天</span>
          <span v-if="c.doneToday" class="done">今天已完成 ✓</span>
        </div>
      </div>
    </div>
  </main>
</template>

<style scoped>
.cards { display: grid; grid-template-columns: 1fr 1fr; gap: 32px; }
@media (orientation: portrait) { .cards { grid-template-columns: 1fr; } }
.subject { min-height: 300px; display: flex; flex-direction: column; gap: 10px; }
.subject.cn { border-top: 10px solid #e85d3f; }
.subject.en { border-top: 10px solid #3f8ce8; }
.name { font-size: 48px; font-weight: 700; }
.where { font-size: 30px; margin-top: auto; }
.count { font-size: 26px; color: var(--accent); }
.foot { display: flex; justify-content: space-between; font-size: 22px; }
.done { color: var(--ok); }
.empty { text-align: center; font-size: 28px; }
</style>
```

- [ ] **Step 4: 今日清单**

`app/src/views/DayList.vue`：

```vue
<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAppStore } from '../stores/app.js'

const props = defineProps({ subject: String })
const store = useAppStore()
const router = useRouter()
const pieces = ref([])
const items = computed(() => store.todayItems(props.subject))
const p = computed(() => store.progress[props.subject])
const firstTodo = computed(() => items.value.findIndex((it, i) => (p.value.done[i] ?? 0) < it.times))

onMounted(async () => {
  pieces.value = await Promise.all(items.value.map((it) => store.getPiece(it.pieceId)))
})
</script>

<template>
  <main class="page">
    <div class="topbar">
      <button @click="router.push('/')">← 返回</button>
      <h1>第 {{ p.week }} 周 · 第 {{ p.day }} 天</h1>
      <button v-if="firstTodo >= 0" class="primary" @click="router.push(`/read/${subject}/${firstTodo}`)">开始读 ▶</button>
    </div>
    <div class="list">
      <div v-for="(it, i) in items" :key="i" class="card row" @click="router.push(`/read/${subject}/${i}`)">
        <span class="tag" :class="it.times > 1 ? 'new' : 'review'">{{ it.times > 1 ? '新学' : '复习' }}</span>
        <span class="title">{{ pieces[i]?.title }}</span>
        <span class="dots">
          <span v-for="n in it.times" :key="n" :class="{ on: (p.done[i] ?? 0) >= n }">●</span>
        </span>
      </div>
    </div>
  </main>
</template>

<style scoped>
.list { display: flex; flex-direction: column; gap: 16px; }
.row { display: flex; align-items: center; gap: 20px; padding: 22px 28px; }
.title { flex: 1; font-size: 32px; }
.tag { font-size: 20px; padding: 6px 14px; border-radius: 12px; color: #fff; }
.tag.new { background: var(--accent); }
.tag.review { background: #9aa7b4; }
.dots span { font-size: 28px; color: #ddd; margin-left: 6px; }
.dots span.on { color: var(--ok); }
</style>
```

- [ ] **Step 5: 构建检查并提交**

Run: `cd app && npm test && npm run build`
Expected: 测试全部通过，build 成功

```bash
git add app/src/components app/src/views/Home.vue app/src/views/DayList.vue
git commit -m "feat: home and today's list"
```

---

### Task 11: 朗读页

**Files:**
- Replace: `app/src/views/Reader.vue`

- [ ] **Step 1: 实现**

`app/src/views/Reader.vue`：

```vue
<script setup>
import { ref, computed, watch, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAppStore } from '../stores/app.js'
import { createPlayer } from '../lib/player.js'
import { recorderSupported, startRecording } from '../lib/recorder.js'
import { saveRecording } from '../lib/recordings.js'
import { dateKey } from '../lib/streak.js'
import PinyinLine from '../components/PinyinLine.vue'

const props = defineProps({ subject: String, index: Number })
const store = useAppStore()
const router = useRouter()
const player = createPlayer()

const piece = ref(null)
const activeLine = ref(-1)
const playing = ref(false)
const recording = ref(null) // handle from startRecording
const lastRecording = ref(null) // Blob
const micError = ref('')
const celebrate = ref('') // '', 'done', 'star'

const items = computed(() => store.todayItems(props.subject))
const item = computed(() => items.value[props.index])
const count = computed(() => store.progress[props.subject].done[props.index] ?? 0)
const canRecord = recorderSupported()

watch(
  () => props.index,
  async () => {
    stopAll()
    lastRecording.value = null
    piece.value = item.value ? await store.getPiece(item.value.pieceId) : null
    // Resolve audio URLs now so the play tap can start audio synchronously
    // (iOS drops the user gesture across an IndexedDB await).
    if (piece.value) await player.prepare(piece.value)
  },
  { immediate: true },
)

function stopAll() {
  player.stop()
  playing.value = false
  activeLine.value = -1
}

async function togglePlay() {
  if (playing.value) return stopAll()
  if (recording.value) await toggleRecord()
  playing.value = true
  await player.play(piece.value, (i) => (activeLine.value = i))
  playing.value = false
}

async function toggleRecord() {
  if (recording.value) {
    const { blob, durationSec } = await recording.value.stop()
    recording.value = null
    lastRecording.value = blob
    await saveRecording({
      date: dateKey(), subject: props.subject, pieceId: piece.value.id,
      round: count.value + 1, durationSec, blob,
    })
    return
  }
  stopAll()
  try {
    recording.value = await startRecording()
    micError.value = ''
  } catch {
    micError.value = '没有麦克风权限：请家长到 iPad 设置 → Safari → 麦克风 里允许'
  }
}

async function playMine() {
  stopAll()
  playing.value = true
  await player.playBlob(lastRecording.value)
  playing.value = false
}

async function markRead() {
  stopAll()
  if (recording.value) await toggleRecord()
  const { dayComplete } = await store.read(props.subject, props.index)
  if (dayComplete) {
    celebrate.value = store.todayEntry()?.star ? 'star' : 'done'
    return
  }
  const done = store.progress[props.subject].done
  if ((done[props.index] ?? 0) >= item.value.times) {
    const next = items.value.findIndex((it, i) => (done[i] ?? 0) < it.times)
    router.replace(`/read/${props.subject}/${next}`)
  }
}

onUnmounted(() => {
  player.dispose()
  recording.value?.stop()
})
</script>

<template>
  <main v-if="celebrate" class="page celebrate">
    <div class="big">{{ celebrate === 'star' ? '⭐' : '🎉' }}</div>
    <p>{{ celebrate === 'star' ? '语文和英语都读完啦，得到一颗星！' : '今天这一科读完啦！' }}</p>
    <button class="primary" @click="router.push('/')">回首页</button>
  </main>

  <main v-else-if="piece" class="page reader">
    <div class="topbar">
      <button @click="router.push(`/day/${subject}`)">← 清单</button>
      <h1>{{ piece.title }}</h1>
      <button v-if="subject === 'cn'" @click="store.setSetting('pinyin', !store.settings.pinyin)">
        拼音 {{ store.settings.pinyin ? '开' : '关' }}
      </button>
      <span class="rounds">第 {{ Math.min(count + 1, item.times) }} / {{ item.times }} 遍</span>
    </div>

    <div class="body">
      <section class="text card">
        <p class="meta muted" v-if="piece.author || piece.titleTranslate">
          {{ piece.subject === 'cn' ? [piece.dynasty, piece.author].filter(Boolean).join(' · ') : piece.titleTranslate }}
        </p>
        <template v-if="piece.subject === 'cn'">
          <PinyinLine v-for="(line, i) in piece.lines" :key="i" :line="line"
                      :show-pinyin="store.settings.pinyin" :active="i === activeLine" />
        </template>
        <template v-else>
          <div v-for="(line, i) in piece.lines" :key="i" class="en-line" :class="{ active: i === activeLine }">
            <p class="en">{{ line.text }}</p>
            <p class="zh muted">{{ line.translate }}</p>
          </div>
        </template>
      </section>

      <section class="actions">
        <button @click="togglePlay">{{ playing ? '⏹ 停止' : '▶ 听范读' }}</button>
        <button :disabled="!canRecord" :class="{ rec: recording }" @click="toggleRecord">
          {{ recording ? '⏺ 录音中…点击结束' : '🎙 录一遍' }}
        </button>
        <button :disabled="!lastRecording" @click="playMine">👂 听我读的</button>
        <button class="primary" @click="markRead">读完一遍 ✓</button>
        <p v-if="micError" class="error">{{ micError }}</p>
      </section>
    </div>
  </main>
</template>

<style scoped>
.body { display: grid; grid-template-columns: 1fr 260px; gap: 28px; align-items: start; }
@media (orientation: portrait) {
  .body { grid-template-columns: 1fr; }
  .actions { flex-direction: row !important; flex-wrap: wrap; }
  .actions button { flex: 1 1 40%; }
}
.text { max-height: calc(100vh - 160px); overflow-y: auto; -webkit-user-select: text; user-select: text; }
.meta { font-size: 24px; margin-top: 0; }
.actions { display: flex; flex-direction: column; gap: 18px; position: sticky; top: 24px; }
.actions button { min-height: 88px; font-size: 26px; }
.actions .rec { background: #e8453c; color: #fff; }
.rounds { font-size: 24px; color: var(--accent); }
.en-line { padding: 8px 14px; border-radius: 16px; margin-bottom: 14px; transition: background .2s; }
.en-line.active { background: var(--accent-soft); }
.en { font-size: 36px; line-height: 1.5; margin: 0; white-space: pre-line; }
.zh { font-size: 22px; margin: 4px 0 0; white-space: pre-line; }
.error { color: #c0392b; font-size: 18px; }
.celebrate { text-align: center; padding-top: 120px; font-size: 32px; }
.celebrate .big { font-size: 160px; }
</style>
```

- [ ] **Step 2: 构建并在本机浏览器冒烟**

Run: `python3 scripts/build_pack.py && cd app && npm run build && npm run dev`
在桌面 Chrome 打开 dev 地址，长按 ⚙️ 进入设置（设置页在 Task 12，此时还是占位）。所以这一步只确认首页能渲染出"还没有晨读内容"、控制台没有报错。完整流程在 Task 12 完成后再验。

- [ ] **Step 3: 提交**

```bash
git add app/src/views/Reader.vue
git commit -m "feat: reader page with read-along, recording and round counting"
```

---

### Task 12: 家长设置页

**Files:**
- Replace: `app/src/views/Settings.vue`

- [ ] **Step 1: 实现**

`app/src/views/Settings.vue`：

```vue
<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAppStore } from '../stores/app.js'
import { importPack } from '../lib/pack.js'
import { dateKey } from '../lib/streak.js'
import { needRefresh, applyUpdate } from '../lib/sw.js'

const store = useAppStore()
const router = useRouter()
const NAMES = { cn: '语文', en: '英语' }

// ---- 导入内容包
const importStatus = ref('')
async function onPack(e) {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file) return
  try {
    const m = await importPack(file, (s) => (importStatus.value = s))
    await store.load()
    importStatus.value = `导入成功：${m.title}`
  } catch (err) {
    importStatus.value = `导入失败：${err.message}`
  }
}

// ---- 计划和位置
const picks = ref({})
function resetPicks() {
  for (const s of ['cn', 'en']) {
    const p = store.progress[s]
    if (p) picks.value[s] = { planId: p.planId, week: p.week, day: p.day }
  }
}
const weeksOf = (s) => store.plans[picks.value[s].planId]?.weeks ?? []
const daysOf = (s) => weeksOf(s).find((w) => w.week === picks.value[s].week)?.days ?? []
function onPlanChange(s) {
  const w = weeksOf(s)[0]
  picks.value[s].week = w.week
  picks.value[s].day = w.days[0].day
}
function onWeekChange(s) {
  picks.value[s].day = daysOf(s)[0].day
}
async function savePlan(s) {
  const { planId, week, day } = picks.value[s]
  if (!confirm(`把${NAMES[s]}进度改到「${store.plans[planId].title} 第 ${week} 周第 ${day} 天」？当天已读遍数会清零。`)) return
  await store.setPlan(s, planId, week, day)
}

// ---- 打卡日历
const month = ref(dateKey().slice(0, 7))
const calendar = computed(() => {
  const [y, m] = month.value.split('-').map(Number)
  const first = new Date(y, m - 1, 1)
  const days = new Date(y, m, 0).getDate()
  const cells = Array((first.getDay() + 6) % 7).fill(null)
  for (let d = 1; d <= days; d++) {
    const key = `${month.value}-${String(d).padStart(2, '0')}`
    cells.push({ d, entry: store.checkins[key] })
  }
  return cells
})
function shiftMonth(n) {
  const [y, m] = month.value.split('-').map(Number)
  month.value = dateKey(new Date(y, m - 1 + n, 1)).slice(0, 7)
}

// ---- 备份
const backupStatus = ref('')
function exportBackup() {
  const blob = new Blob([JSON.stringify(store.exportBackup())], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `chendu-backup-${dateKey()}.json`
  a.click()
  URL.revokeObjectURL(a.href)
}
async function onBackup(e) {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file) return
  try {
    await store.importBackup(JSON.parse(await file.text()))
    resetPicks()
    backupStatus.value = '已恢复进度和打卡'
  } catch (err) {
    backupStatus.value = `恢复失败：${err.message}`
  }
}

// ---- 存储
const storage = ref({ persisted: null, usageMB: 0 })
onMounted(async () => {
  resetPicks()
  const est = await navigator.storage?.estimate?.()
  storage.value = {
    persisted: await navigator.storage?.persisted?.(),
    usageMB: est ? Math.round(est.usage / 1e6) : 0,
  }
})
</script>

<template>
  <main class="page settings">
    <div class="topbar">
      <button @click="router.push('/')">← 返回</button>
      <h1>家长设置</h1>
    </div>

    <section v-if="needRefresh" class="card">
      <h2>有新版本</h2>
      <button class="primary" @click="applyUpdate(true)">立即更新</button>
    </section>

    <section class="card">
      <h2>导入内容包</h2>
      <p class="muted">从"文件"App 选择 chendu-g1.zip 或 chendu-text.zip。重新导入同一个包会更新内容，不影响进度和录音。</p>
      <input type="file" accept=".zip,application/zip" @change="onPack" />
      <p>{{ importStatus }}</p>
    </section>

    <section class="card" v-for="s in ['cn', 'en']" :key="s">
      <h2>{{ NAMES[s] }}进度</h2>
      <p v-if="!picks[s]" class="muted">还没有{{ NAMES[s] }}内容。</p>
      <div v-else class="row">
        <select v-model="picks[s].planId" @change="onPlanChange(s)">
          <option v-for="p in store.plansFor(s)" :key="p.id" :value="p.id">{{ p.title }}</option>
        </select>
        <select v-model.number="picks[s].week" @change="onWeekChange(s)">
          <option v-for="w in weeksOf(s)" :key="w.week" :value="w.week">第 {{ w.week }} 周</option>
        </select>
        <select v-model.number="picks[s].day">
          <option v-for="d in daysOf(s)" :key="d.day" :value="d.day">第 {{ d.day }} 天</option>
        </select>
        <button class="primary" @click="savePlan(s)">保存</button>
      </div>
    </section>

    <section class="card">
      <h2>打卡日历</h2>
      <div class="row">
        <button @click="shiftMonth(-1)">‹</button>
        <strong>{{ month }}</strong>
        <button @click="shiftMonth(1)">›</button>
      </div>
      <div class="cal">
        <span v-for="w in ['一','二','三','四','五','六','日']" :key="w" class="muted">{{ w }}</span>
        <span v-for="(c, i) in calendar" :key="i" class="cell">
          <template v-if="c">
            <b>{{ c.d }}</b>
            <small>{{ c.entry?.star ? '⭐' : [c.entry?.cn && '语', c.entry?.en && '英'].filter(Boolean).join('') }}</small>
          </template>
        </span>
      </div>
    </section>

    <section class="card">
      <h2>录音</h2>
      <button @click="router.push('/recordings')">录音管理 →</button>
    </section>

    <section class="card">
      <h2>备份进度和打卡</h2>
      <p class="muted">备份不包含录音和内容包。</p>
      <div class="row">
        <button @click="exportBackup">导出备份</button>
        <label class="file-btn">导入备份<input type="file" accept=".json,application/json" @change="onBackup" /></label>
      </div>
      <p>{{ backupStatus }}</p>
    </section>

    <section class="card">
      <h2>存储</h2>
      <p>已用约 {{ storage.usageMB }} MB</p>
      <p v-if="storage.persisted === false" class="warn">
        尚未获得持久存储，iPad 空间不足时数据可能被系统清理。请先把 App 添加到主屏幕，再从主屏幕打开并导入一次内容包。
      </p>
    </section>
  </main>
</template>

<style scoped>
.settings section { margin-bottom: 24px; font-size: 22px; }
h2 { margin-top: 0; }
.row { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; }
select, input[type=file] { font-size: 22px; padding: 12px; border-radius: 12px; }
.cal { display: grid; grid-template-columns: repeat(7, 1fr); gap: 8px; margin-top: 16px; text-align: center; }
.cell { min-height: 64px; background: var(--bg); border-radius: 12px; display: flex; flex-direction: column; justify-content: center; }
.file-btn { padding: 16px 24px; background: var(--card); border-radius: 20px; box-shadow: 0 2px 6px rgba(0,0,0,.08); }
.file-btn input { display: none; }
.warn { color: #c0392b; }
</style>
```

- [ ] **Step 2: 桌面浏览器端到端冒烟**

Run: `cd app && npm run dev`
在桌面 Chrome 中依次确认：
1. 长按 ⚙️ 2 秒进入设置；导入 `dist-packs/chendu-g1.zip`，状态文字从"写入音频 n 个"走到"导入成功"。
2. 回首页，出现语文"一年级上 第 1 周 · 第 1 天 0/3 篇"和英语卡片。
3. 进语文清单，看到《咏鹅》等 3 篇，都标着"新学"和两个圆点。
4. 进朗读页：拼音能显示和关闭；"听范读"播放真人音频，高亮大致随行移动；点"读完一遍"两次后自动跳到下一篇。
5. 读完 3 篇后出现"今天这一科读完啦"，回首页显示"今天已完成 ✓"和"连续 1 天"。
6. 导入 `chendu-text.zip`，在设置里把语文切到"二年级上"，朗读页显示自动生成的拼音，听范读改用 TTS。
7. 导出备份成功下载 JSON。

有问题就修，修完再继续。

- [ ] **Step 3: 提交**

```bash
git add app/src/views/Settings.vue
git commit -m "feat: parent settings (pack import, plan position, calendar, backup)"
```

---

### Task 13: 录音管理页

**Files:**
- Replace: `app/src/views/Recordings.vue`

- [ ] **Step 1: 实现**

`app/src/views/Recordings.vue`：

```vue
<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAppStore } from '../stores/app.js'
import { listRecordings, deleteRecording, deleteMonth, groupByDate, totalBytes } from '../lib/recordings.js'
import { createPlayer } from '../lib/player.js'

const store = useAppStore()
const router = useRouter()
const player = createPlayer()
const list = ref([])
const titles = ref({})
const playingId = ref(null)

const groups = computed(() => groupByDate(list.value))
const months = computed(() => [...new Set(list.value.map((r) => r.date.slice(0, 7)))])
const totalMB = computed(() => (totalBytes(list.value) / 1e6).toFixed(1))

async function refresh() {
  list.value = await listRecordings()
  for (const r of list.value) {
    if (!titles.value[r.pieceId]) titles.value[r.pieceId] = (await store.getPiece(r.pieceId))?.title ?? r.pieceId
  }
}

async function play(r) {
  if (playingId.value === r.id) {
    player.stop()
    playingId.value = null
    return
  }
  playingId.value = r.id
  await player.playBlob(r.blob)
  if (playingId.value === r.id) playingId.value = null
}

async function remove(r) {
  if (!confirm(`删除这条录音（${titles.value[r.pieceId]}）？`)) return
  await deleteRecording(r.id)
  await refresh()
}

async function removeMonth(m) {
  const n = list.value.filter((r) => r.date.startsWith(m)).length
  if (!confirm(`删除 ${m} 的全部 ${n} 条录音？`)) return
  await deleteMonth(m)
  await refresh()
}

onMounted(refresh)
onUnmounted(() => player.dispose())
</script>

<template>
  <main class="page">
    <div class="topbar">
      <button @click="router.push('/settings')">← 设置</button>
      <h1>录音管理</h1>
      <span class="muted">{{ list.length }} 条 · {{ totalMB }} MB</span>
    </div>

    <div class="row months" v-if="months.length">
      <button v-for="m in months" :key="m" @click="removeMonth(m)">删除 {{ m }}</button>
    </div>
    <p v-else class="muted">还没有录音。</p>

    <section v-for="g in groups" :key="g.date" class="card group">
      <h2>{{ g.date }}</h2>
      <div v-for="r in g.items" :key="r.id" class="item">
        <span class="subj">{{ r.subject === 'cn' ? '语' : '英' }}</span>
        <span class="title">{{ titles[r.pieceId] }} · 第 {{ r.round }} 遍 · {{ r.durationSec }} 秒</span>
        <button @click="play(r)">{{ playingId === r.id ? '⏹' : '▶' }}</button>
        <button @click="remove(r)">🗑</button>
      </div>
    </section>
  </main>
</template>

<style scoped>
.months { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 20px; }
.months button { font-size: 18px; min-height: 48px; }
.group { margin-bottom: 20px; }
.group h2 { margin-top: 0; }
.item { display: flex; align-items: center; gap: 16px; padding: 8px 0; font-size: 22px; }
.title { flex: 1; }
.subj { background: var(--accent-soft); border-radius: 10px; padding: 4px 10px; }
.item button { min-height: 52px; padding: 8px 18px; }
</style>
```

- [ ] **Step 2: 冒烟**

Run: `cd app && npm run dev`
在桌面 Chrome 朗读页录一段，然后进入设置 → 录音管理，确认能看到这条录音、能播放、能删除，月份批量删除也正常。

- [ ] **Step 3: 全量测试、构建、提交**

Run: `cd app && npm test && npm run build`
Expected: 全部通过

```bash
git add app/src/views/Recordings.vue
git commit -m "feat: recordings management page"
```

---

### Task 14: 发布到 GitHub Pages 和 iPad 实机验收

这一步对外发布，**执行前先征得用户同意**，并由用户提供或创建 GitHub 仓库。

- [ ] **Step 1: 发布前检查，确认不会公开内容**

```bash
git ls-files | grep -E '^(data|dist-packs)/|\.zip$|\.mp3$' && echo "STOP" || echo "clean"
grep -rn "7f3a9338" $(git ls-files) && echo "STOP: token 泄露" || echo "no token"
```
Expected: `clean` 和 `no token`

- [ ] **Step 2: 用户确认后推送**

```bash
git remote add origin <用户提供的仓库地址>
git push -u origin main
```
然后让用户在 GitHub 仓库 Settings → Pages 里把 Source 设为 "GitHub Actions"，等 deploy workflow 跑绿。

- [ ] **Step 3: iPad 实机验收清单**（和用户一起做）

1. 在 Safari 打开 Pages 地址，分享 → 添加到主屏幕，从主屏幕图标打开（全屏，没有地址栏）。
2. 把 `chendu-g1.zip` 用隔空投送发到 iPad 并存到"文件"，在设置里导入，进度文字走完、显示导入成功。
3. 设置 → 存储 不显示"尚未获得持久存储"的警告。
4. 语文朗读：拼音 ruby 排版正常，开关有效；真人范读能播放，行高亮大致跟得上。
5. 英语朗读：逐段播放，高亮到对应的段。
6. 录一遍：首次弹出麦克风授权，录完能回放；录音管理里能看到这条。
7. 读完一天：出现庆祝页，首页连续天数 +1；两科都读完时得一颗星。
8. 横屏、竖屏切换后布局正常，按钮都能点到。
9. 打开飞行模式后从主屏幕打开 App，能正常朗读和播放音频。
10. 导入 `chendu-text.zip`，切到二年级上，自动拼音和 TTS 朗读正常。

把发现的问题记下来，逐个修复后重新部署。
