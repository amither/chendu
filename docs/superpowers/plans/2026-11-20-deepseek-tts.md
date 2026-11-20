# DeepSeek 朗读 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 没有真人朗读的篇目，可以在设置里选择用 DeepSeek 语音合成朗读（默认女声 stella），合成结果缓存在本机。

**Architecture:** `deepseek.js` 增加 `synthesize`，`wav.js` 增加 `fixWavHeader`（DeepSeek 流式返回的 WAV 头里长度是 0xFFFFFFFF，Safari 可能不播）；新模块 `ttscache.js` 按"音色 + 文字的 SHA-1"把合成结果存进 IndexedDB 的 `audio` store（key 前缀 `tts/`，不与内容包的 `audio/` 冲突）。播放器 `prepare()` 先准备真人音频，再在后台逐行合成缺音频的行（并发 3），合成好的放进已准备的 URL 表（`tts:<行号>`）；播放时某行还没合成好就用系统语音。iOS 只允许在点击时开始播放，所以首个声音不是现成音频时，先同步"解锁"同一个 `<audio>` 元素。

**Tech Stack:** Vue 3、Pinia、idb、Vitest、fake-indexeddb；DeepSeek `POST /v1/tools/tts`（`{text, voice_id: 'stella'|'tide', format: 'wav'}`，返回 24kHz 16-bit 单声道 WAV，约 1.3 秒/行，已确认允许 GitHub Pages 跨域）。

**设计决定（已与用户确认）：** 设置里每科一个"没有真人朗读时用"选项（iPad 系统语音 / DeepSeek 朗读），默认系统语音；DeepSeek 音色默认女声 stella，可选男声 tide；复用"录音打分"里的密钥；失败或没合成好时回落到系统语音；设置里显示缓存大小，可清空。DeepSeek 朗读不支持调语速，选 DeepSeek 时隐藏语速。

**环境注意：** 同 `2026-11-20-recording-scoring.md`：npm 命令前 `export npm_config_cache=$TMPDIR/npm-cache`，在 `app/` 下运行；DB 测试文件开头 `import 'fake-indexeddb/auto'`；绝不把密钥写进文件；提交信息结尾加 `Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>`；不动 `docs/`、`publish/`，不推送。

---

### Task 1: 合成接口和 WAV 头修正

**Files:**
- Modify: `app/src/lib/wav.js`、`app/src/lib/deepseek.js`
- Test: `app/tests/wav.test.js`、`app/tests/deepseek.test.js`（追加）

- [ ] **Step 1: 写失败测试**

`app/tests/wav.test.js` 追加（import 加上 `fixWavHeader`）：

```js
test('fixWavHeader fills in streamed (0xFFFFFFFF) sizes', () => {
  const buf = encodeWav(new Float32Array([0, 0.5, -0.5]), 24000)
  const v = new DataView(buf)
  v.setUint32(4, 0xffffffff, true)
  v.setUint32(40, 0xffffffff, true)
  expect(fixWavHeader(buf)).toBe(buf)
  expect(v.getUint32(4, true)).toBe(buf.byteLength - 8)
  expect(v.getUint32(40, true)).toBe(6)
})

test('fixWavHeader leaves non-WAV data alone', () => {
  const buf = new TextEncoder().encode('{"error":1}').buffer
  expect(new Uint8Array(fixWavHeader(buf))).toEqual(new TextEncoder().encode('{"error":1}'))
})
```

`app/tests/deepseek.test.js` 追加（import 加上 `synthesize`）：

```js
test('synthesize posts text and voice and returns a fixed WAV blob', async () => {
  let body
  const wav = new Uint8Array(46)
  wav.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0)
  new DataView(wav.buffer).setUint32(4, 0xffffffff, true)
  wav.set([...'WAVEfmt '].map((c) => c.charCodeAt(0)), 8)
  new DataView(wav.buffer).setUint32(16, 0, true) // empty fmt chunk keeps the test small
  wav.set([...'data'].map((c) => c.charCodeAt(0)), 20)
  new DataView(wav.buffer).setUint32(24, 0xffffffff, true)
  const fetchImpl = async (url, init) => {
    body = { url, auth: init.headers.Authorization, json: JSON.parse(init.body) }
    return new Response(wav.slice(0, 30), { status: 200, headers: { 'content-type': 'audio/wav' } })
  }
  const blob = await synthesize('sk-x', '鹅鹅鹅', 'tide', { fetchImpl })
  expect(body).toEqual({
    url: 'https://api.deepseek.com/v1/tools/tts', auth: 'Bearer sk-x',
    json: { text: '鹅鹅鹅', voice_id: 'tide', format: 'wav' },
  })
  expect(blob.type).toBe('audio/wav')
  const v = new DataView(await blob.arrayBuffer())
  expect(v.getUint32(4, true)).toBe(22)
  expect(v.getUint32(24, true)).toBe(2)
})

test('synthesize classifies errors', async () => {
  const r = await synthesize('k', 'x', 'stella', { fetchImpl: async () => new Response('{}', { status: 401 }) })
    .catch((e) => e.kind)
  expect(r).toBe('auth')
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd app && npx vitest run tests/wav.test.js tests/deepseek.test.js`
Expected: FAIL（`fixWavHeader` / `synthesize` 不存在）

- [ ] **Step 3: 实现**

`app/src/lib/wav.js` 追加：

```js
// DeepSeek streams WAV with 0xFFFFFFFF in the RIFF and data sizes; fill in
// the real sizes so every player (Safari included) accepts the file.
export function fixWavHeader(buf) {
  const v = new DataView(buf)
  const id = (o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3))
  if (buf.byteLength < 12 || id(0) !== 'RIFF' || id(8) !== 'WAVE') return buf
  v.setUint32(4, buf.byteLength - 8, true)
  for (let o = 12; o + 8 <= buf.byteLength; o += 8 + v.getUint32(o + 4, true)) {
    if (id(o) === 'data') {
      v.setUint32(o + 4, buf.byteLength - o - 8, true)
      break
    }
  }
  return buf
}
```

`app/src/lib/deepseek.js`：先读现有 `call()`。给它的第三个参数加一个 `as` 选项（默认 `'json'`），把末尾的 `return await res.json()` 改成 `return await (as === 'arrayBuffer' ? res.arrayBuffer() : res.json())`，保留现有的错误分类（读 body 失败时的 timeout/server 处理也要覆盖 arrayBuffer）。然后追加：

```js
import { fixWavHeader } from './wav.js'

export async function synthesize(key, text, voice = 'stella', opts = {}) {
  const buf = await call(`${BASE}/v1/tools/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ text, voice_id: voice, format: 'wav' }),
  }, { timeoutMs: 30000, as: 'arrayBuffer', ...opts })
  return new Blob([fixWavHeader(buf)], { type: 'audio/wav' })
}
```

（import 放到文件顶部。）

- [ ] **Step 4: 运行，确认通过**

Run: `cd app && npx vitest run tests/wav.test.js tests/deepseek.test.js && npm test`
Expected: 全部通过

- [ ] **Step 5: 提交**

```bash
git add app/src/lib/wav.js app/src/lib/deepseek.js app/tests/wav.test.js app/tests/deepseek.test.js
git commit -m "feat: DeepSeek speech synthesis with WAV header fix"
```

---

### Task 2: 合成缓存

**Files:**
- Create: `app/src/lib/ttscache.js`
- Test: `app/tests/ttscache.test.js`

- [ ] **Step 1: 写失败测试**

`app/tests/ttscache.test.js`：

```js
import { test, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { getDB, resetDB } from '../src/lib/db.js'
import { ttsKey, cachedSpeech, ttsCacheStats, clearTtsCache } from '../src/lib/ttscache.js'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  resetDB()
})

test('ttsKey depends on voice and text and never collides with pack audio', async () => {
  const a = await ttsKey('stella', '鹅')
  expect(a).toMatch(/^tts\/stella\/[0-9a-f]{40}$/)
  expect(await ttsKey('stella', '鹅')).toBe(a)
  expect(await ttsKey('tide', '鹅')).not.toBe(a)
  expect(await ttsKey('stella', '鸭')).not.toBe(a)
})

test('cachedSpeech synthesizes once, then serves from IndexedDB', async () => {
  let calls = 0
  const synth = async (key, text, voice) => {
    calls++
    expect([key, text, voice]).toEqual(['sk', '鹅', 'stella'])
    return new Blob(['wav'], { type: 'audio/wav' })
  }
  const a = await cachedSpeech('sk', 'stella', '鹅', synth)
  const b = await cachedSpeech('sk', 'stella', '鹅', synth)
  expect(calls).toBe(1)
  expect(await a.text()).toBe('wav')
  expect(await b.text()).toBe('wav')
})

test('stats and clear only touch tts entries', async () => {
  const db = await getDB()
  await db.put('audio', new Blob(['pack-audio']), 'audio/a.mp3')
  const synth = async () => new Blob(['12345'])
  await cachedSpeech('sk', 'stella', '一', synth)
  await cachedSpeech('sk', 'tide', '二', synth)
  expect(await ttsCacheStats()).toEqual({ count: 2, bytes: 10 })
  await clearTtsCache()
  expect(await ttsCacheStats()).toEqual({ count: 0, bytes: 0 })
  expect(await db.get('audio', 'audio/a.mp3')).toBeTruthy()
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd app && npx vitest run tests/ttscache.test.js`
Expected: FAIL，模块不存在

- [ ] **Step 3: 实现**

`app/src/lib/ttscache.js`：

```js
import { getDB } from './db.js'
import { synthesize } from './deepseek.js'

// Synthesized lines live in the `audio` store under tts/<voice>/<sha1(text)>,
// so a piece read again (337 repeats each piece over several days) costs
// nothing and works offline.
const PREFIX = 'tts/'
const range = () => IDBKeyRange.bound(PREFIX, `${PREFIX}\uffff`)

async function sha1(text) {
  const d = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function ttsKey(voice, text) {
  return `${PREFIX}${voice}/${await sha1(text)}`
}

export async function cachedSpeech(key, voice, text, synth = synthesize) {
  const db = await getDB()
  const k = await ttsKey(voice, text)
  const hit = await db.get('audio', k)
  if (hit) return hit
  const blob = await synth(key, text, voice)
  await db.put('audio', blob, k)
  return blob
}

export async function ttsCacheStats() {
  const blobs = await (await getDB()).getAll('audio', range())
  return { count: blobs.length, bytes: blobs.reduce((n, b) => n + b.size, 0) }
}

export async function clearTtsCache() {
  await (await getDB()).delete('audio', range())
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd app && npx vitest run tests/ttscache.test.js && npm test`
Expected: 全部通过

- [ ] **Step 5: 提交**

```bash
git add app/src/lib/ttscache.js app/tests/ttscache.test.js
git commit -m "feat: cache synthesized speech in IndexedDB"
```

---

### Task 3: 设置项和播放器接入

**Files:**
- Modify: `app/src/stores/app.js`、`app/src/lib/player.js`、`app/src/views/Reader.vue`
- Test: `app/tests/store.test.js`（追加）

- [ ] **Step 1: 写失败测试**

`app/tests/store.test.js` 追加：

```js
test('tts engine defaults to system; cloudTts needs deepseek engine and a key', async () => {
  const s = useAppStore()
  await s.load()
  expect(s.settings.tts.cn).toMatchObject({ engine: 'system', dsVoice: 'stella' })
  expect(s.cloudTts('cn')).toBeNull()
  await s.setSetting('tts', { ...s.settings.tts, cn: { ...s.settings.tts.cn, engine: 'deepseek' } })
  expect(s.cloudTts('cn')).toBeNull() // no key yet
  await s.setSetting('scoring', { key: 'sk-x', auto: true })
  expect(s.cloudTts('cn')).toEqual({ key: 'sk-x', voice: 'stella' })
  expect(s.cloudTts('en')).toBeNull()
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd app && npx vitest run tests/store.test.js`
Expected: 新测试失败

- [ ] **Step 3: 实现 store**

`app/src/stores/app.js`：
- `DEFAULT_TTS` 两科都加 `engine: 'system', dsVoice: 'stella'`。
- 加方法并导出：

```js
  // DeepSeek voice for lines without real audio, or null to use the system voice.
  function cloudTts(subject) {
    const t = settings.value.tts[subject]
    const key = settings.value.scoring.key
    return t?.engine === 'deepseek' && key ? { key, voice: t.dsVoice } : null
  }
```

- [ ] **Step 4: 播放器**

`app/src/lib/player.js`（先通读现有文件）：

1. import：`import { cachedSpeech } from './ttscache.js'` 和 `import { encodeWav } from './wav.js'`；`createPlayer` 注释补充 `opts.cloud(subject)`：返回 `{ key, voice }` 或 null。
2. 加"解锁"：

```js
  // iOS lets a media element play only when play() is first called inside a
  // tap. When the first sound isn't ready audio (system voice, or synthesis
  // still running), play a moment of silence now so later lines may play.
  let silentUrl = null
  function unlock() {
    if (!el) return
    silentUrl ??= URL.createObjectURL(new Blob([encodeWav(new Float32Array(1600), 16000)], { type: 'audio/wav' }))
    el.src = silentUrl
    el.play()?.catch?.(() => {})
  }
```

3. `prepare(piece)`：在 `prepared = { piece, map }` 之后加后台合成（不 await）：

```js
    synthesizeMissing(piece, seq)
  }

  // Fills prepared.map with tts:<line> URLs for lines without real audio.
  // Runs in the background; play() uses whatever is ready when a line starts.
  async function synthesizeMissing(piece, seq) {
    const cloud = opts.cloud?.(piece.subject)
    if (!cloud || (piece.subject === 'cn' && piece.audio)) return
    const todo = piece.lines.map((l, i) => i).filter((i) => !piece.lines[i].audio)
    const worker = async () => {
      while (todo.length && seq === prepSeq) {
        const i = todo.shift()
        try {
          const blob = await cachedSpeech(cloud.key, cloud.voice, lineText(piece.lines[i]))
          if (seq === prepSeq) prepared.map.set(`tts:${i}`, URL.createObjectURL(blob))
        } catch {
          // This line falls back to the system voice.
        }
      }
    }
    await Promise.all([worker(), worker(), worker()])
  }
```

（注意：`prepare` 里原有的 `}` 结束位置要调整，`synthesizeMissing` 是 `createPlayer` 内部的函数。）

4. `play(piece, onLine)`：在 `const lang = …` 之后、第一次播放之前，同步判断首个声音是否是现成 URL，不是就解锁：

```js
    const firstPath = piece.subject === 'cn' && piece.audio ? piece.audio : (piece.lines[0]?.audio || 'tts:0')
    if (!ready || !prepared.map.get(firstPath)) unlock()
```

   行循环里取 URL 改为：

```js
        const u = ready ? (prepared.map.get(line.audio || `tts:${i}`) ?? null) : await urlFor(line.audio)
```

5. `sample(text, subject)`：

```js
  async function sample(text, subject) {
    stop()
    const cloud = opts.cloud?.(subject)
    if (cloud) {
      unlock()
      try {
        return await playBlob(await cachedSpeech(cloud.key, cloud.voice, text))
      } catch {
        // fall back to the system voice below
      }
    }
    await speak(text, subject === 'cn' ? 'zh-CN' : 'en-US', subject)
  }
```

6. `dispose()` 里顺便 `if (silentUrl) URL.revokeObjectURL(silentUrl); silentUrl = null`。

- [ ] **Step 5: Reader 传入 cloud**

`app/src/views/Reader.vue`：`createPlayer({ tts: () => store.settings.tts, cloud: (s) => store.cloudTts(s) })`。

- [ ] **Step 6: 运行并提交**

Run: `cd app && npm test && npx vite build`
Expected: 全部通过，构建无警告

```bash
git add app/src/stores/app.js app/src/lib/player.js app/src/views/Reader.vue app/tests/store.test.js
git commit -m "feat: read lines without real audio with DeepSeek voices"
```

---

### Task 4: 设置页

**Files:**
- Modify: `app/src/views/Settings.vue`

- [ ] **Step 1: 脚本**

- `ttsPlayer` 改为 `createPlayer({ tts: () => store.settings.tts, cloud: (s) => store.cloudTts(s) })`。
- import `ttsCacheStats, clearTtsCache` from `'../lib/ttscache.js'`。
- 加：

```js
const DS_VOICES = [{ id: 'stella', label: '女声 stella' }, { id: 'tide', label: '男声 tide' }]
const ttsCache = ref({ count: 0, bytes: 0 })
async function refreshTtsCache() {
  ttsCache.value = await ttsCacheStats()
}
async function clearCache() {
  if (!confirm('清空 DeepSeek 朗读缓存？下次朗读会重新生成。')) return
  await clearTtsCache()
  await refreshTtsCache()
}
```

- `onMounted` 里调用 `refreshTtsCache()`；试听结束后也调用一次（`@click="ttsPlayer.sample(SAMPLE[s], s).then(refreshTtsCache)"`）。

- [ ] **Step 2: 模板**

"朗读声音"卡片里每科的那一行改为（保留原有系统语音的两个下拉框，只在选系统语音时显示）：

```vue
      <div v-for="s in ['cn', 'en']" :key="s" class="row tts-row">
        <strong>{{ NAMES[s] }}</strong>
        <select :value="store.settings.tts[s].engine" @change="setTts(s, 'engine', $event.target.value)">
          <option value="system">iPad 系统语音</option>
          <option value="deepseek">DeepSeek 朗读</option>
        </select>
        <template v-if="store.settings.tts[s].engine === 'deepseek'">
          <select :value="store.settings.tts[s].dsVoice" @change="setTts(s, 'dsVoice', $event.target.value)">
            <option v-for="v in DS_VOICES" :key="v.id" :value="v.id">{{ v.label }}</option>
          </select>
        </template>
        <template v-else>
          <!-- 原有的系统语音下拉框和语速下拉框，原样保留 -->
        </template>
        <button @click="ttsPlayer.sample(SAMPLE[s], s).then(refreshTtsCache)">试听</button>
      </div>
      <p v-if="['cn', 'en'].some((s) => store.settings.tts[s].engine === 'deepseek') && !store.settings.scoring.key" class="warn">
        DeepSeek 朗读要用下面「录音打分」里的密钥，还没填时会用 iPad 系统语音。
      </p>
      <p class="muted">
        DeepSeek 朗读需要联网，生成过的会存在这台 iPad 上，再读不花钱、不用网。缓存：{{ ttsCache.count }} 段，{{ (ttsCache.bytes / 1e6).toFixed(1) }} MB
        <button v-if="ttsCache.count" class="small" @click="clearCache">清空</button>
      </p>
```

原有卡片顶部的说明文字改为：`没有真人朗读的篇目（如五、六年级）用这里选的声音朗读。`；"增强语音"提示只在该科选系统语音时显示（`v-show="store.settings.tts[s].engine === 'system' && !hasGoodVoice(s)"`）。

样式加 `.small { min-height: 40px; font-size: 16px; padding: 6px 14px; margin-left: 8px; }`。

- [ ] **Step 3: 构建并提交**

Run: `cd app && npm test && npx vite build`
Expected: 全部通过

```bash
git add app/src/views/Settings.vue
git commit -m "feat: choose DeepSeek or system voice per subject in settings"
```

---

### Task 5: 验证（控制者执行）

- [ ] 浏览器冒烟（假接口）：拦截 `/v1/tools/tts` 返回一段真实 WAV（头部 0xFFFFFFFF），导入 `chendu-text.zip`，语文切到五年级上并选 DeepSeek 朗读 + 假密钥；打开朗读页，等后台合成完成（看 IndexedDB `tts/` 条目数等于行数），点听范读，确认播放的是 blob URL 而不是 speechSynthesis；再次打开同一篇不再请求接口；接口返回 500 时回落到系统语音；有真人音频的一年级篇目不发合成请求。设置页试听、缓存统计、清空。
- [ ] 真实接口：用环境变量 `DS_KEY` 合成五年级一篇，确认在 Chrome 能播放、时长合理；把合成结果送 ASR 回听，检查内容一致（生僻字除外）。
