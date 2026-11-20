# 录音打分 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 孩子录完一遍后，用 DeepSeek 语音识别 + deepseek-reasoner 比对打分，显示星级、分数、评语，并在原文上标出读错和漏读的字。

**Architecture:** 纯逻辑（编号表、提示词、结果校验、算分、标字、WAV 编码）放在 `src/lib/scoring.js` 和 `src/lib/wav.js`，全部单元测试；网络调用在 `src/lib/deepseek.js`（可注入 fetch）；`src/lib/scorer.js` 串起整个流程并把分数写回 `recordings`；页面只负责显示。分数不影响进度。

**Tech Stack:** Vue 3、Pinia、idb、pinyin-pro、Vitest、fake-indexeddb；DeepSeek `/v1/tools/asr` 与 `/chat/completions`（`deepseek-reasoner`）。

**Spec:** `docs/superpowers/specs/2026-11-20-recording-scoring-design.md`

**环境注意：**
- 所有 npm/npx 命令前 `export npm_config_cache=$TMPDIR/npm-cache`，在 `app/` 下运行。
- 测试 DB 的文件开头必须 `import 'fake-indexeddb/auto'`。
- **绝不把 API 密钥写进任何文件。** 真实接口测试只通过环境变量 `DS_KEY` 传入。
- 每个提交信息结尾空一行加 `Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>`。
- 本仓库在 `/Users/arsir/other_code/chendu`（分支 `feat/pwa`）。`publish/` 是公开仓库的副本，由控制者同步，实现者不要动。

---

## 文件结构

```
app/src/lib/scoring.js      纯逻辑：toneless、tokensFor、splitEnLine、buildMessages、parseResult、
                            referenceRate、computeScore、starsFor、marksFor
app/src/lib/wav.js          mixdown、resample、encodeWav（纯）+ blobToWav（浏览器）
app/src/lib/deepseek.js     ScoringError、transcribe、chatJSON、messageFor
app/src/lib/scorer.js       mediaSeconds、referenceSeconds、scoreRecording
app/src/lib/recordings.js   + saveScore
app/src/stores/app.js       settings.scoring 默认值；备份不含密钥、恢复时保留本机密钥
app/src/components/PinyinLine.vue   + marks 属性
app/src/views/Settings.vue  + 录音打分卡片
app/src/views/Reader.vue    + 自动打分、分数卡、标字
app/src/views/Recordings.vue + 星级、评语、打分/重新打分
app/tests/scoring.test.js, wav.test.js, deepseek.test.js, scorer.test.js, store.test.js（追加）
```

---

### Task 1: 打分纯逻辑

**Files:**
- Create: `app/src/lib/scoring.js`
- Test: `app/tests/scoring.test.js`

- [ ] **Step 1: 写失败测试**

`app/tests/scoring.test.js`：

```js
import { test, expect } from 'vitest'
import {
  toneless, tokensFor, splitEnLine, buildMessages, parseResult,
  referenceRate, computeScore, starsFor, marksFor,
} from '../src/lib/scoring.js'

const cn = {
  id: 'cn-1172', subject: 'cn', title: '咏鹅', author: '骆宾王', dynasty: '唐代',
  lines: [
    { chars: [{ c: '鹅', p: 'é' }, { c: '，', p: '' }, { c: '曲', p: 'qū' }, { c: '绿', p: 'lǜ' }, { c: '。', p: '' }] },
    { text: '白毛' },
  ],
}
const en = {
  id: 'en-1', subject: 'en', title: 'Apple',
  lines: [{ text: "Apple round,\napple red." }, { text: "I don't know." }],
}

test('toneless strips tones and writes ü as v', () => {
  expect(toneless('qū')).toBe('qu')
  expect(toneless('lǜ')).toBe('lv')
  expect(toneless('lü')).toBe('lv')
  expect(toneless('É')).toBe('e')
})

test('tokensFor chinese: han chars only, with toneless pinyin and line/col', () => {
  expect(tokensFor(cn)).toEqual([
    { text: '鹅', py: 'e', line: 0, col: 0 },
    { text: '曲', py: 'qu', line: 0, col: 2 },
    { text: '绿', py: 'lv', line: 0, col: 3 },
    { text: '白', py: 'bai', line: 1, col: 0 },
    { text: '毛', py: 'mao', line: 1, col: 1 },
  ])
})

test('tokensFor english: words with per-line word index', () => {
  expect(tokensFor(en).map((t) => [t.text, t.line, t.col])).toEqual([
    ['Apple', 0, 0], ['round', 0, 1], ['apple', 0, 2], ['red', 0, 3],
    ['I', 1, 0], ["don't", 1, 1], ['know', 1, 2],
  ])
})

test('splitEnLine keeps separators and numbers words like tokensFor', () => {
  expect(splitEnLine("Hi, you!")).toEqual([
    { text: 'Hi', word: 0 }, { text: ', ', word: null }, { text: 'you', word: 1 }, { text: '!', word: null },
  ])
})

test('buildMessages chinese includes numbered table with pinyin, header and recognized pinyin', () => {
  const [sys, user] = buildMessages(cn, tokensFor(cn), '鹅，区绿白毛。')
  expect(sys.role).toBe('system')
  expect(sys.content).toContain('拼音相同')
  expect(user.content).toContain('0:鹅(e) 1:曲(qu) 2:绿(lv) 3:白(bai) 4:毛(mao)')
  expect(user.content).toContain('标题：咏鹅；作者：骆宾王；朝代：唐代')
  expect(user.content).toContain('识别文字：鹅，区绿白毛。')
  expect(user.content).toContain('识别拼音：e qu lv bai mao')
})

test('buildMessages english has no pinyin line', () => {
  const [sys, user] = buildMessages(en, tokensFor(en), 'apple round')
  expect(sys.content).toContain('不区分大小写')
  expect(user.content).toContain('0:Apple 1:round 2:apple 3:red')
  expect(user.content).toContain('标题：Apple')
  expect(user.content).not.toContain('识别拼音')
})

test('parseResult validates, dedupes, clamps and prefers missed over wrong', () => {
  const r = parseResult('```json\n{"wrong":[3,3,1,9,-1,1.5],"missed":[1,2],"extra":2,"comment":"  很好  "}\n```', 5)
  expect(r).toEqual({ wrong: [3], missed: [1, 2], extra: 2, comment: '很好' })
  expect(parseResult('{"wrong":[],"missed":[],"extra":-3}', 5)).toEqual({ wrong: [], missed: [], extra: 0, comment: '' })
  expect(parseResult(`{"wrong":[],"missed":[],"extra":0,"comment":"${'好'.repeat(80)}"}`, 5).comment).toHaveLength(60)
  expect(() => parseResult('not json', 5)).toThrow()
  expect(() => parseResult('{"wrong":"x","missed":[]}', 5)).toThrow()
})

test('referenceRate uses reference seconds or a default', () => {
  expect(referenceRate('cn', 30, 10)).toBe(3)
  expect(referenceRate('cn', 30, null)).toBe(3)
  expect(referenceRate('en', 30, 0)).toBe(2)
  expect(referenceRate('en', 30, 10)).toBe(3)
})

test('computeScore: 80% accuracy + 20% fluency', () => {
  expect(computeScore({ n: 10, wrong: [], missed: [], extra: 0, rate: 3, refRate: 3 }))
    .toEqual({ score: 100, stars: 3, acc: 1, flu: 1 })
  // 2 missed, 1 wrong, 2 extra → acc = (10-3-1)/10 = 0.6; rate 1.5x → flu 0.5
  expect(computeScore({ n: 10, wrong: [1], missed: [2, 3], extra: 2, rate: 4.5, refRate: 3 }))
    .toEqual({ score: 58, stars: 0, acc: 0.6, flu: 0.5 })
  expect(computeScore({ n: 0, wrong: [], missed: [], extra: 0, rate: 0, refRate: 3 }).score).toBe(0)
})

test('starsFor thresholds', () => {
  expect([100, 90, 89, 75, 74, 60, 59, 0].map(starsFor)).toEqual([3, 3, 2, 2, 1, 1, 0, 0])
})

test('marksFor maps token indices to line/col', () => {
  const tokens = tokensFor(cn)
  expect(marksFor(tokens, { wrong: [1], missed: [3, 4] })).toEqual({
    0: { 2: 'wrong' },
    1: { 0: 'missed', 1: 'missed' },
  })
  expect(marksFor(tokens, null)).toEqual({})
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd app && npx vitest run tests/scoring.test.js`
Expected: FAIL，`Cannot find module '../src/lib/scoring.js'`

- [ ] **Step 3: 实现**

`app/src/lib/scoring.js`：

```js
import { pinyin } from 'pinyin-pro'
import { lineChars } from './piece.js'

const HAN = /\p{Script=Han}/u
const WORD = /[A-Za-z0-9']+/g

// Pinyin without tone marks, with ü written as v, for comparing readings.
export function toneless(p) {
  return p.normalize('NFD').replace(/u\u0308/g, 'v').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

// The units the child is scored on: Chinese characters (with pinyin) or
// English words, numbered in reading order. line/col locate each one on
// screen (col = index in lineChars for Chinese, word index for English).
export function tokensFor(piece) {
  const tokens = []
  piece.lines.forEach((line, li) => {
    if (piece.subject === 'cn') {
      lineChars(line).forEach((ch, col) => {
        if (!HAN.test(ch.c)) return
        const p = ch.p || pinyin(ch.c, { toneType: 'none' })
        tokens.push({ text: ch.c, py: toneless(p), line: li, col })
      })
    } else {
      let col = 0
      for (const m of line.text.matchAll(WORD)) tokens.push({ text: m[0], line: li, col: col++ })
    }
  })
  return tokens
}

// Splits an English line into words and the text between them; word is the
// same per-line index tokensFor uses, or null for separators.
export function splitEnLine(text) {
  const parts = []
  let word = 0
  text.split(/([A-Za-z0-9']+)/).forEach((t, i) => {
    if (t) parts.push({ text: t, word: i % 2 ? word++ : null })
  })
  return parts
}

const SYSTEM_CN = `你在帮小学老师核对孩子的语文晨读录音。你会收到：
- 原文编号表：每个字一个编号，括号里是不带声调的拼音；
- 标题、作者、朝代（孩子朗读时读出这些是正常的，不算多读）；
- 语音识别得到的文字，以及它的不带声调拼音。
判断规则：
- 语音识别经常写成同音字，只要拼音相同（不看声调）就算读对，例如"清"识别成"轻"、"歌"识别成"哥"都算对。
- wrong：拼音不同的字；missed：原文有但没读到的字；extra：标题、作者、朝代以外多读出来的字数。
- comment 写给低年级孩子：一句话，先具体鼓励；只能提到 wrong、missed 里的字；不用"不及格""错误很多"等字眼；30 字以内。
只输出 JSON：{"wrong": [编号], "missed": [编号], "extra": 整数, "comment": "评语"}`

const SYSTEM_EN = `你在帮小学英语老师核对孩子的英语晨读录音。你会收到：原文编号表（每个单词一个编号）、标题，以及语音识别得到的文字。
判断规则：
- 不区分大小写，忽略标点；孩子读出标题是正常的，不算多读。
- wrong：读成了别的单词；missed：原文有但没读到的单词；extra：标题以外多读出来的单词数。
- comment 用中文写给低年级孩子：一句话，先具体鼓励；只能提到 wrong、missed 里的单词；30 字以内。
只输出 JSON：{"wrong": [编号], "missed": [编号], "extra": 整数, "comment": "评语"}`

export function buildMessages(piece, tokens, recognized) {
  const cn = piece.subject === 'cn'
  const table = tokens.map((t, i) => (cn ? `${i}:${t.text}(${t.py})` : `${i}:${t.text}`)).join(' ')
  const head = cn
    ? `标题：${piece.title}；作者：${piece.author ?? '无'}；朝代：${piece.dynasty ?? '无'}`
    : `标题：${piece.title}`
  let user = `原文编号表：${table}\n${head}\n识别文字：${recognized}`
  if (cn) {
    const han = recognized.replace(/[^\p{Script=Han}]/gu, '')
    const py = han ? pinyin(han, { toneType: 'none', type: 'array' }).map(toneless).join(' ') : ''
    user += `\n识别拼音：${py}`
  }
  return [
    { role: 'system', content: cn ? SYSTEM_CN : SYSTEM_EN },
    { role: 'user', content: user },
  ]
}

// Validates the model's JSON. Throws when it isn't usable.
export function parseResult(content, n) {
  const obj = JSON.parse(content.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''))
  if (!obj || !Array.isArray(obj.wrong) || !Array.isArray(obj.missed)) throw new Error('模型返回格式不对')
  const ids = (a) => [...new Set(a.filter((x) => Number.isInteger(x) && x >= 0 && x < n))].sort((x, y) => x - y)
  const missed = ids(obj.missed)
  const wrong = ids(obj.wrong).filter((x) => !missed.includes(x))
  const extra = Number.isInteger(obj.extra) && obj.extra > 0 ? obj.extra : 0
  const comment = typeof obj.comment === 'string' ? obj.comment.trim().slice(0, 60) : ''
  return { wrong, missed, extra, comment }
}

export const DEFAULT_RATE = { cn: 3, en: 2 } // chars or words per second

export function referenceRate(subject, n, refSeconds) {
  return refSeconds > 0 ? n / refSeconds : DEFAULT_RATE[subject]
}

export function starsFor(score) {
  return score >= 90 ? 3 : score >= 75 ? 2 : score >= 60 ? 1 : 0
}

export function computeScore({ n, wrong, missed, extra, rate, refRate }) {
  const acc = n ? Math.max(0, n - wrong.length - missed.length - 0.5 * extra) / n : 0
  const flu = rate > 0 && refRate > 0 ? Math.max(0, 1 - Math.abs(rate / refRate - 1)) : 0
  const score = Math.round(100 * (0.8 * acc + 0.2 * flu))
  return { score, stars: starsFor(score), acc, flu }
}

// { [line]: { [col]: 'wrong' | 'missed' } } for highlighting the text.
export function marksFor(tokens, result) {
  const marks = {}
  if (!result) return marks
  const mark = (i, kind) => {
    const t = tokens[i]
    if (t) (marks[t.line] ??= {})[t.col] = kind
  }
  result.wrong.forEach((i) => mark(i, 'wrong'))
  result.missed.forEach((i) => mark(i, 'missed'))
  return marks
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd app && npx vitest run tests/scoring.test.js`
Expected: 11 passed。若 pinyin-pro 对"白""毛"给出不同结果，以实际输出修正测试期望并在报告中说明（这两个字是单音字，正常不会）。

- [ ] **Step 5: 提交**

```bash
git add app/src/lib/scoring.js app/tests/scoring.test.js
git commit -m "feat: scoring logic (token table, prompt, result check, score)"
```

---

### Task 2: WAV 转换

**Files:**
- Create: `app/src/lib/wav.js`
- Test: `app/tests/wav.test.js`

- [ ] **Step 1: 写失败测试**

`app/tests/wav.test.js`：

```js
import { test, expect } from 'vitest'
import { mixdown, resample, encodeWav } from '../src/lib/wav.js'

test('mixdown averages channels', () => {
  expect([...mixdown([new Float32Array([1, 0]), new Float32Array([0, 1])])]).toEqual([0.5, 0.5])
  const mono = new Float32Array([0.25])
  expect(mixdown([mono])).toBe(mono)
})

test('resample to a lower rate averages blocks and keeps duration', () => {
  const out = resample(new Float32Array([1, 1, 1, 0, 0, 0]), 48000, 16000)
  expect([...out]).toEqual([1, 0])
  expect(resample(new Float32Array(44100), 44100, 16000)).toHaveLength(16000)
  const same = new Float32Array([1])
  expect(resample(same, 16000, 16000)).toBe(same)
})

test('encodeWav writes a 16-bit mono PCM header and clamped samples', () => {
  const buf = encodeWav(new Float32Array([0, 1, -1, 2]), 16000)
  const v = new DataView(buf)
  const str = (o, n) => String.fromCharCode(...new Uint8Array(buf, o, n))
  expect(buf.byteLength).toBe(44 + 8)
  expect(str(0, 4)).toBe('RIFF')
  expect(v.getUint32(4, true)).toBe(36 + 8)
  expect(str(8, 8)).toBe('WAVEfmt ')
  expect(v.getUint16(20, true)).toBe(1) // PCM
  expect(v.getUint16(22, true)).toBe(1) // mono
  expect(v.getUint32(24, true)).toBe(16000)
  expect(v.getUint32(28, true)).toBe(32000)
  expect(v.getUint16(34, true)).toBe(16)
  expect(str(36, 4)).toBe('data')
  expect(v.getUint32(40, true)).toBe(8)
  expect([0, 1, 2, 3].map((i) => v.getInt16(44 + i * 2, true))).toEqual([0, 32767, -32768, 32767])
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd app && npx vitest run tests/wav.test.js`
Expected: FAIL，模块不存在

- [ ] **Step 3: 实现**

`app/src/lib/wav.js`：

```js
// Recordings (audio/mp4 on iPad) → 16 kHz mono 16-bit WAV for speech recognition.

export function mixdown(channels) {
  if (channels.length === 1) return channels[0]
  const out = new Float32Array(channels[0].length)
  for (const ch of channels) for (let i = 0; i < out.length; i++) out[i] += ch[i] / channels.length
  return out
}

// Averages the source samples behind each output sample (a crude low-pass,
// good enough for speech).
export function resample(samples, fromRate, toRate) {
  if (fromRate === toRate) return samples
  const ratio = fromRate / toRate
  const out = new Float32Array(Math.floor(samples.length / ratio))
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio)
    const end = Math.min(samples.length, Math.max(start + 1, Math.floor((i + 1) * ratio)))
    let sum = 0
    for (let j = start; j < end; j++) sum += samples[j]
    out[i] = sum / (end - start)
  }
  return out
}

export function encodeWav(samples, rate) {
  const buf = new ArrayBuffer(44 + samples.length * 2)
  const v = new DataView(buf)
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF')
  v.setUint32(4, 36 + samples.length * 2, true)
  str(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return buf
}

// Browser only. Resolves { wav: Blob, seconds }.
export async function blobToWav(blob, rate = 16000) {
  const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext
  const ctx = new Ctx()
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer())
    const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
    const samples = resample(mixdown(channels), audio.sampleRate, rate)
    return { wav: new Blob([encodeWav(samples, rate)], { type: 'audio/wav' }), seconds: audio.duration }
  } finally {
    ctx.close?.()
  }
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd app && npx vitest run tests/wav.test.js`
Expected: 3 passed

- [ ] **Step 5: 提交**

```bash
git add app/src/lib/wav.js app/tests/wav.test.js
git commit -m "feat: convert recordings to 16 kHz mono WAV"
```

---

### Task 3: DeepSeek 接口

**Files:**
- Create: `app/src/lib/deepseek.js`
- Test: `app/tests/deepseek.test.js`

- [ ] **Step 1: 写失败测试**

`app/tests/deepseek.test.js`：

```js
import { test, expect } from 'vitest'
import { transcribe, chatJSON, ScoringError, messageFor } from '../src/lib/deepseek.js'

const ok = (body) => async () => new Response(JSON.stringify(body), { status: 200 })
const status = (code) => async () => new Response('{}', { status: code })

test('transcribe posts the wav as multipart with the key', async () => {
  let seen
  const fetchImpl = async (url, init) => {
    seen = { url, init }
    return new Response(JSON.stringify({ text: ' 鹅鹅鹅 ', duration_ms: 2300 }))
  }
  const r = await transcribe('sk-x', new Blob(['w'], { type: 'audio/wav' }), { fetchImpl })
  expect(r).toEqual({ text: '鹅鹅鹅', durationMs: 2300 })
  expect(seen.url).toBe('https://api.deepseek.com/v1/tools/asr')
  expect(seen.init.headers.Authorization).toBe('Bearer sk-x')
  expect(seen.init.body.get('file')).toBeInstanceOf(Blob)
})

test('chatJSON uses deepseek-reasoner with json output and returns the content', async () => {
  let body
  const fetchImpl = async (_url, init) => {
    body = JSON.parse(init.body)
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"a":1}' } }] }))
  }
  expect(await chatJSON('sk-x', [{ role: 'user', content: 'hi' }], { fetchImpl })).toBe('{"a":1}')
  expect(body.model).toBe('deepseek-reasoner')
  expect(body.response_format).toEqual({ type: 'json_object' })
})

test('errors are classified', async () => {
  const kind = (p) => p.then(() => 'ok', (e) => e instanceof ScoringError && e.kind)
  const wav = new Blob(['w'])
  expect(await kind(transcribe('k', wav, { fetchImpl: status(401) }))).toBe('auth')
  expect(await kind(transcribe('k', wav, { fetchImpl: status(402) }))).toBe('balance')
  expect(await kind(transcribe('k', wav, { fetchImpl: status(500) }))).toBe('server')
  expect(await kind(transcribe('k', wav, { fetchImpl: async () => { throw new TypeError('x') } }))).toBe('network')
  const hang = (_u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted'))))
  expect(await kind(transcribe('k', wav, { fetchImpl: hang, timeoutMs: 10 }))).toBe('timeout')
  expect(await kind(chatJSON('k', [], { fetchImpl: ok({ text: 'x' }) }))).toBe('ok')
})

test('messageFor gives parent/child friendly text', () => {
  expect(messageFor(new ScoringError('auth', ''))).toContain('密钥')
  expect(messageFor(new ScoringError('balance', ''))).toContain('余额')
  expect(messageFor(new ScoringError('short', ''))).toContain('再读一遍')
  expect(messageFor(new Error('boom'))).toContain('重新打分')
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd app && npx vitest run tests/deepseek.test.js`
Expected: FAIL，模块不存在

- [ ] **Step 3: 实现**

`app/src/lib/deepseek.js`：

```js
const BASE = 'https://api.deepseek.com'

// kind: auth | balance | server | network | timeout | bad (unusable model
// output) | short (nothing to score)
export class ScoringError extends Error {
  constructor(kind, message) {
    super(message)
    this.kind = kind
  }
}

async function call(url, init, { fetchImpl = globalThis.fetch, timeoutMs }) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    let res
    try {
      res = await fetchImpl(url, { ...init, signal: ctrl.signal })
    } catch (e) {
      throw new ScoringError(ctrl.signal.aborted ? 'timeout' : 'network', e.message)
    }
    if (res.status === 401 || res.status === 403) throw new ScoringError('auth', `HTTP ${res.status}`)
    if (res.status === 402) throw new ScoringError('balance', 'HTTP 402')
    if (!res.ok) throw new ScoringError('server', `HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

export async function transcribe(key, wav, opts = {}) {
  const form = new FormData()
  form.append('file', wav, 'reading.wav')
  const j = await call(`${BASE}/v1/tools/asr`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
  }, { timeoutMs: 30000, ...opts })
  return { text: (j.text ?? '').trim(), durationMs: j.duration_ms ?? 0 }
}

export async function chatJSON(key, messages, opts = {}) {
  const j = await call(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: 'deepseek-reasoner', response_format: { type: 'json_object' }, messages }),
  }, { timeoutMs: 90000, ...opts })
  return j.choices?.[0]?.message?.content ?? ''
}

export function messageFor(err) {
  switch (err?.kind) {
    case 'auth': return '打分密钥不对，请家长在设置里检查'
    case 'balance': return 'DeepSeek 账户余额不足，请家长充值'
    case 'short': return '没听清，再读一遍试试'
    default: return '这次没打成分，可以在录音管理里重新打分'
  }
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd app && npx vitest run tests/deepseek.test.js`
Expected: 4 passed

- [ ] **Step 5: 提交**

```bash
git add app/src/lib/deepseek.js app/tests/deepseek.test.js
git commit -m "feat: DeepSeek ASR and chat calls with error classification"
```

---

### Task 4: 打分流程、存分数、设置与备份

**Files:**
- Create: `app/src/lib/scorer.js`
- Modify: `app/src/lib/recordings.js`（加 `saveScore`）、`app/src/stores/app.js`
- Test: `app/tests/scorer.test.js`；`app/tests/store.test.js`（追加）

- [ ] **Step 1: 写失败测试**

`app/tests/scorer.test.js`：

```js
import { test, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { getDB, resetDB } from '../src/lib/db.js'
import { saveRecording } from '../src/lib/recordings.js'
import { scoreRecording, referenceSeconds } from '../src/lib/scorer.js'
import { ScoringError } from '../src/lib/deepseek.js'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  resetDB()
})

const piece = {
  id: 'cn-1', subject: 'cn', title: '鹅', author: '骆宾王', dynasty: '唐代', audio: 'audio/a.mp3',
  lines: [{ chars: ['鹅', '鹅', '鹅', '曲', '项', '向', '天', '歌'].map((c) => ({ c, p: '' })) }],
}

async function seed() {
  const blob = new Blob(['r'], { type: 'audio/mp4' })
  const id = await saveRecording({ date: '2026-11-20', subject: 'cn', pieceId: 'cn-1', round: 1, durationSec: 4, blob })
  return { id, blob, subject: 'cn', pieceId: 'cn-1' }
}

const deps = (over = {}) => ({
  toWav: async () => ({ wav: new Blob(['w']), seconds: 4 }),
  asr: async () => ({ text: '鹅鹅鹅曲项向天哥', durationMs: 4000 }),
  chat: async () => '{"wrong":[],"missed":[6],"extra":0,"comment":"真棒"}',
  referenceSeconds: async () => null,
  ...over,
})

test('scores and saves the result on the recording', async () => {
  const rec = await seed()
  const s = await scoreRecording(rec, piece, 'sk', deps())
  // n=8, missed 1 → acc 7/8; rate 2/s vs default 3/s → flu 2/3 → 70+13.3 = 83
  expect(s).toMatchObject({ n: 8, missed: [6], wrong: [], extra: 0, comment: '真棒', score: 83, stars: 2, rate: 2, refRate: 3 })
  expect(s.recognized).toBe('鹅鹅鹅曲项向天哥')
  expect((await (await getDB()).get('recordings', rec.id)).score.score).toBe(83)
})

test('reference rate counts title/author/dynasty for chinese', async () => {
  const rec = await seed()
  const s = await scoreRecording(rec, piece, 'sk', deps({ referenceSeconds: async () => 6 }))
  // (8 + 鹅骆宾王唐代 6) / 6s
  expect(s.refRate).toBeCloseTo(14 / 6)
})

test('retries once on unusable model output, then gives up', async () => {
  const rec = await seed()
  let calls = 0
  const flaky = async () => (++calls === 1 ? 'oops' : '{"wrong":[],"missed":[],"extra":0}')
  expect((await scoreRecording(rec, piece, 'sk', deps({ chat: flaky }))).score).toBeGreaterThan(0)
  expect(calls).toBe(2)
  await expect(scoreRecording(rec, piece, 'sk', deps({ chat: async () => 'oops' })))
    .rejects.toMatchObject({ kind: 'bad' })
})

test('short or silent recordings are rejected before calling the model', async () => {
  const rec = await seed()
  let chatCalled = false
  const chat = async () => { chatCalled = true; return '{}' }
  await expect(scoreRecording(rec, piece, 'sk', deps({ toWav: async () => ({ wav: new Blob(), seconds: 0.5 }), chat })))
    .rejects.toMatchObject({ kind: 'short' })
  await expect(scoreRecording(rec, piece, 'sk', deps({ asr: async () => ({ text: '', durationMs: 3000 }), chat })))
    .rejects.toMatchObject({ kind: 'short' })
  expect(chatCalled).toBe(false)
})

test('API errors propagate unchanged', async () => {
  const rec = await seed()
  const asr = async () => { throw new ScoringError('auth', 'HTTP 401') }
  await expect(scoreRecording(rec, piece, 'sk', deps({ asr }))).rejects.toMatchObject({ kind: 'auth' })
  expect((await (await getDB()).get('recordings', rec.id)).score).toBeUndefined()
})

test('referenceSeconds sums model audio durations, null when any is missing', async () => {
  const db = await getDB()
  await db.put('audio', new Blob(['a']), 'audio/a.mp3')
  await db.put('audio', new Blob(['b']), 'audio/b.mp3')
  const measure = async () => 5
  expect(await referenceSeconds(piece, measure)).toBe(5)
  const en = { subject: 'en', lines: [{ audio: 'audio/a.mp3' }, { audio: 'audio/b.mp3' }] }
  expect(await referenceSeconds(en, measure)).toBe(10)
  expect(await referenceSeconds({ subject: 'en', lines: [{ audio: 'audio/x.mp3' }] }, measure)).toBeNull()
  expect(await referenceSeconds({ subject: 'cn', lines: [{ text: '鹅' }] }, measure)).toBeNull()
})
```

在 `app/tests/store.test.js` 末尾追加：

```js
test('scoring settings default, backup leaves the key out, restore keeps the local key', async () => {
  const s = useAppStore()
  await s.load()
  expect(s.settings.scoring).toEqual({ key: '', auto: true })
  await s.setSetting('scoring', { key: 'sk-secret', auto: false })
  const backup = s.exportBackup()
  expect(JSON.stringify(backup)).not.toContain('sk-secret')
  expect(backup.settings.scoring.auto).toBe(false)
  await s.importBackup(backup)
  expect(s.settings.scoring).toEqual({ key: 'sk-secret', auto: false })
})
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd app && npx vitest run tests/scorer.test.js tests/store.test.js`
Expected: scorer 报模块不存在；store 新测试失败（`settings.scoring` 为 undefined）

- [ ] **Step 3: 实现**

`app/src/lib/recordings.js` 末尾追加：

```js
export async function saveScore(id, score) {
  const db = await getDB()
  const tx = db.transaction('recordings', 'readwrite')
  const rec = await tx.store.get(id)
  if (rec) await tx.store.put({ ...rec, score })
  await tx.done
}
```

`app/src/lib/scorer.js`：

```js
import { getDB } from './db.js'
import { countChars } from './highlight.js'
import { tokensFor, buildMessages, parseResult, referenceRate, computeScore } from './scoring.js'
import { transcribe, chatJSON, ScoringError } from './deepseek.js'
import { blobToWav } from './wav.js'
import { saveScore } from './recordings.js'

// Browser only: duration of an audio Blob in seconds, or null.
export function mediaSeconds(blob) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob)
    const a = new Audio()
    let settled = false
    const done = (v) => {
      if (settled) return
      settled = true
      URL.revokeObjectURL(url)
      resolve(v)
    }
    a.preload = 'metadata'
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : null)
    a.onerror = () => done(null)
    setTimeout(() => done(null), 5000)
    a.src = url
  })
}

// Length of the model reading: the whole-piece audio for Chinese, the sum of
// line audio for English; null when there is no real audio.
export async function referenceSeconds(piece, measure = mediaSeconds) {
  const paths = piece.subject === 'cn' ? [piece.audio] : piece.lines.map((l) => l.audio)
  if (!paths.length || paths.some((p) => !p)) return null
  const db = await getDB()
  let total = 0
  for (const p of paths) {
    const blob = await db.get('audio', p)
    const s = blob ? await measure(blob) : null
    if (!s) return null
    total += s
  }
  return total
}

export async function scoreRecording(rec, piece, key, deps = {}) {
  const {
    toWav = blobToWav, asr = transcribe, chat = chatJSON, referenceSeconds: refSecs = referenceSeconds,
  } = deps
  const { wav, seconds } = await toWav(rec.blob)
  if (!(seconds >= 1)) throw new ScoringError('short', '录音太短')
  const { text, durationMs } = await asr(key, wav)
  if (!text) throw new ScoringError('short', '没有识别到声音')

  const tokens = tokensFor(piece)
  const messages = buildMessages(piece, tokens, text)
  let result
  for (let attempt = 0; !result; attempt++) {
    try {
      result = parseResult(await chat(key, messages), tokens.length)
    } catch (e) {
      if (e instanceof ScoringError) throw e
      if (attempt >= 1) throw new ScoringError('bad', e.message)
    }
  }

  const n = tokens.length
  const lead = piece.subject === 'cn' ? countChars(`${piece.title}${piece.author ?? ''}${piece.dynasty ?? ''}`) : 0
  const rate = n / ((durationMs || seconds * 1000) / 1000)
  const refRate = referenceRate(piece.subject, n + lead, await refSecs(piece))
  const score = {
    ...result,
    ...computeScore({ n, ...result, rate, refRate }),
    n, recognized: text, rate, refRate, scoredAt: Date.now(),
  }
  await saveScore(rec.id, score)
  return score
}
```

`app/src/stores/app.js`：
1. 在 `DEFAULT_TTS` 下面加 `const DEFAULT_SCORING = { key: '', auto: true }`，并让 `withDefaults` 返回值里多一项 `scoring: { ...DEFAULT_SCORING, ...s.scoring }`。
2. `exportBackup` 里 `settings: settings.value` 改为：

```js
      // The API key stays on this iPad.
      settings: { ...settings.value, scoring: { ...settings.value.scoring, key: '' } },
```

3. `importBackup` 写入 settings 的那一行，把 `backup.settings ?? {}` 换成：

```js
{ ...(backup.settings ?? {}), scoring: { ...backup.settings?.scoring, key: settings.value.scoring.key } }
```

（先读完 `importBackup` 的现有代码再改，保持它的事务和校验逻辑不变。）

- [ ] **Step 4: 运行，确认通过**

Run: `cd app && npx vitest run tests/scorer.test.js tests/store.test.js && npm test`
Expected: scorer 6 passed，store 全部通过，总数全部通过

- [ ] **Step 5: 提交**

```bash
git add app/src/lib/scorer.js app/src/lib/recordings.js app/src/stores/app.js app/tests/scorer.test.js app/tests/store.test.js
git commit -m "feat: scoring pipeline, saved scores, key kept out of backups"
```

---

### Task 5: 设置页"录音打分"卡片

**Files:**
- Modify: `app/src/views/Settings.vue`

- [ ] **Step 1: 脚本部分**

在 Settings.vue 的 `<script setup>` 里加 import：

```js
import { transcribe, messageFor } from '../lib/deepseek.js'
import { encodeWav } from '../lib/wav.js'
```

在"朗读声音"那段脚本后面加：

```js
// ---- 录音打分
const scoringMsg = ref('')
const testing = ref(false)
async function setScoring(key, value) {
  await store.setSetting('scoring', { ...store.settings.scoring, [key]: value })
  scoringMsg.value = ''
}
// One second of silence: checks the key and network without real audio.
async function testScoring() {
  testing.value = true
  scoringMsg.value = ''
  try {
    const wav = new Blob([encodeWav(new Float32Array(16000), 16000)], { type: 'audio/wav' })
    await transcribe(store.settings.scoring.key, wav)
    scoringMsg.value = '密钥可用 ✓'
  } catch (e) {
    scoringMsg.value = messageFor(e)
  } finally {
    testing.value = false
  }
}
```

- [ ] **Step 2: 模板**

在"朗读声音"卡片后面插入：

```vue
    <section class="card">
      <h2>录音打分</h2>
      <p class="muted">孩子每录一遍，用 DeepSeek 识别录音并打分（只作鼓励，不影响进度）。录音会上传到 DeepSeek；密钥只保存在这台 iPad 上，不会出现在备份里。</p>
      <div class="row">
        <input class="key" type="password" autocomplete="off" placeholder="DeepSeek API 密钥 sk-…"
               :value="store.settings.scoring.key" @change="setScoring('key', $event.target.value.trim())" />
        <label class="check">
          <input type="checkbox" :checked="store.settings.scoring.auto" @change="setScoring('auto', $event.target.checked)" />
          录完自动打分
        </label>
        <button :disabled="!store.settings.scoring.key || testing" @click="testScoring">{{ testing ? '测试中…' : '测试' }}</button>
      </div>
      <p v-if="scoringMsg">{{ scoringMsg }}</p>
    </section>
```

样式里加：

```css
.key { font-size: 20px; padding: 12px; border-radius: 12px; border: 1px solid #ddd; min-width: 360px; }
.check { display: flex; align-items: center; gap: 8px; }
.check input { width: 24px; height: 24px; }
```

- [ ] **Step 3: 构建并提交**

Run: `cd app && npm test && npx vite build`
Expected: 全部通过，构建无警告

```bash
git add app/src/views/Settings.vue
git commit -m "feat: scoring key and switch in settings"
```

---

### Task 6: 朗读页自动打分和标字

**Files:**
- Modify: `app/src/components/PinyinLine.vue`、`app/src/views/Reader.vue`

- [ ] **Step 1: PinyinLine 支持标字**

`defineProps` 加 `marks: Object`（`{ [col]: 'wrong' | 'missed' }`），模板改为：

```vue
    <ruby v-for="(ch, i) in chars" :key="i" :class="marks?.[i]">{{ ch.c }}<rt>{{ showPinyin ? ch.p : '' }}</rt></ruby>
```

样式加：

```css
ruby.wrong { color: #d93025; text-decoration: underline wavy #d93025; text-underline-offset: 8px; }
ruby.missed { color: #c4bcb2; }
```

- [ ] **Step 2: Reader 脚本**

import 增加：

```js
import { scoreRecording } from '../lib/scorer.js'
import { messageFor } from '../lib/deepseek.js'
import { tokensFor, marksFor, splitEnLine } from '../lib/scoring.js'
```

状态和函数（放在 `busy` 附近）：

```js
// Latest score for this piece: { status: 'scoring' | 'done' | 'error', score?, message? }
const scoring = ref(null)
let scoreToken = 0
const marks = computed(() =>
  scoring.value?.status === 'done' && piece.value ? marksFor(tokensFor(piece.value), scoring.value.score) : {})

function clearScore() {
  scoreToken++
  scoring.value = null
}

// Runs in the background: the child can keep reading while it scores.
async function maybeScore(rec, p) {
  const { key, auto } = store.settings.scoring
  if (!key || !auto) return
  const my = ++scoreToken
  scoring.value = { status: 'scoring' }
  try {
    const score = await scoreRecording(rec, p, key)
    if (my === scoreToken) scoring.value = { status: 'done', score }
  } catch (e) {
    if (my === scoreToken) scoring.value = { status: 'error', message: messageFor(e) }
  }
}
```

在 watch(`[props.subject, props.index]`) 回调开头（`stopAll()` 之后）调用 `clearScore()`。

`toggleRecord` 的"停止录音"分支改为保存后打分：

```js
  if (recording.value) {
    const { blob, durationSec } = await recording.value.stop()
    recording.value = null
    lastRecording.value = blob
    const p = piece.value
    try {
      const rec = { date: dateKey(), subject: props.subject, pieceId: p.id, round: count.value + 1, durationSec, blob }
      const id = await saveRecording(rec)
      maybeScore({ ...rec, id }, p)
    } catch {
      micError.value = '录音保存失败'
    }
    return
  }
```

并在"开始录音"分支 `stopAll()` 之后调用 `clearScore()`。

- [ ] **Step 3: Reader 模板**

语文行传入标字：

```vue
          <PinyinLine v-for="(line, i) in piece.lines" :key="i" :line="line" :marks="marks[i]"
                      :show-pinyin="store.settings.pinyin" :active="i === activeLine" />
```

英语行按单词渲染：

```vue
            <p class="en">
              <template v-for="(part, k) in splitEnLine(line.text)" :key="k">
                <span v-if="part.word !== null" :class="marks[i]?.[part.word]">{{ part.text }}</span>
                <template v-else>{{ part.text }}</template>
              </template>
            </p>
```

在 `.actions` 里、错误提示 `<p v-if="micError">` 之前加分数卡：

```vue
        <div v-if="scoring" class="score-card" :class="scoring.status">
          <template v-if="scoring.status === 'scoring'">打分中…</template>
          <template v-else-if="scoring.status === 'error'">{{ scoring.message }}</template>
          <template v-else>
            <div class="stars">{{ scoring.score.stars ? '⭐'.repeat(scoring.score.stars) : '再试一次也很棒' }}</div>
            <div class="num">{{ scoring.score.score }} 分</div>
            <div class="muted">读对 {{ scoring.score.n - scoring.score.wrong.length - scoring.score.missed.length }}/{{ scoring.score.n }} {{ subject === 'cn' ? '字' : '词' }}</div>
            <div v-if="scoring.score.comment" class="comment">{{ scoring.score.comment }}</div>
          </template>
        </div>
```

样式加：

```css
.score-card { background: var(--card); border-radius: 20px; padding: 16px; text-align: center; font-size: 22px; box-shadow: 0 2px 6px rgba(0,0,0,.08); }
.score-card.scoring { color: var(--muted); }
.score-card .stars { font-size: 34px; }
.score-card .num { font-size: 30px; font-weight: 700; color: var(--accent); }
.score-card .comment { font-size: 20px; margin-top: 6px; }
.en span.wrong { color: #d93025; text-decoration: underline wavy #d93025; }
.en span.missed { color: #c4bcb2; }
@media (orientation: portrait) { .score-card { flex: 1 1 100%; } }
```

（竖屏的 `@media` 若已存在，就把 `.score-card { flex: 1 1 100%; }` 加进现有那段。）

- [ ] **Step 4: 构建并提交**

Run: `cd app && npm test && npx vite build`
Expected: 全部通过，构建无 Vue 警告

```bash
git add app/src/components/PinyinLine.vue app/src/views/Reader.vue
git commit -m "feat: score each recording in the reader and mark misread words"
```

---

### Task 7: 录音管理显示分数、重新打分

**Files:**
- Modify: `app/src/views/Recordings.vue`

- [ ] **Step 1: 脚本**

import 增加：

```js
import { scoreRecording } from '../lib/scorer.js'
import { messageFor } from '../lib/deepseek.js'
```

加：

```js
const scoringIds = ref({})
async function rescore(r) {
  const piece = await store.getPiece(r.pieceId)
  if (!piece) return alert('找不到这篇课文，可能需要重新导入内容包')
  scoringIds.value = { ...scoringIds.value, [r.id]: true }
  try {
    await scoreRecording(r, piece, store.settings.scoring.key)
    await refresh()
  } catch (e) {
    alert(messageFor(e))
  } finally {
    const { [r.id]: _, ...rest } = scoringIds.value
    scoringIds.value = rest
  }
}
```

- [ ] **Step 2: 模板**

每条录音的 `.item` 改为：

```vue
      <div v-for="r in g.items" :key="r.id" class="item">
        <span class="subj">{{ r.subject === 'cn' ? '语' : '英' }}</span>
        <span class="title">
          {{ titles[r.pieceId] }} · 第 {{ r.round }} 遍 · {{ r.durationSec }} 秒
          <template v-if="r.score">
            · <b class="score">{{ r.score.stars ? '⭐'.repeat(r.score.stars) : '' }} {{ r.score.score }} 分</b>
            <small v-if="r.score.comment" class="muted comment">{{ r.score.comment }}</small>
          </template>
        </span>
        <button v-if="store.settings.scoring.key" :disabled="scoringIds[r.id]" @click="rescore(r)">
          {{ scoringIds[r.id] ? '打分中…' : r.score ? '重新打分' : '打分' }}
        </button>
        <button @click="play(r)">{{ playingId === r.id ? '⏹' : '▶' }}</button>
        <button @click="remove(r)">🗑</button>
      </div>
```

样式加：

```css
.score { color: var(--accent); }
.comment { display: block; font-size: 18px; }
```

- [ ] **Step 3: 构建并提交**

Run: `cd app && npm test && npx vite build`
Expected: 全部通过

```bash
git add app/src/views/Recordings.vue
git commit -m "feat: show scores and rescore in recordings"
```

---

### Task 8: 浏览器冒烟（假接口）

不改代码，只验证。用 Playwright（`/tmp/claude-501/rv1213/node_modules/playwright-core`）+ 本机 Chrome（`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`），Chrome 可能需要在沙箱外运行；开发服务器 `npx vite --host 127.0.0.1 --port 5186`，结束后关掉。脚本放 `/tmp/claude-501/scoresmoke/`，不进仓库。

- [ ] 用 `page.route('https://api.deepseek.com/**', …)` 拦截两个接口，返回固定 JSON（带 `access-control-allow-origin: *`）：ASR 返回 `{text:'鹅鹅鹅曲项向天哥。白毛浮绿水。', duration_ms: 8000}`，对话返回 `{choices:[{message:{content:'{"wrong":[4],"missed":[13,14,15,16,17],"extra":0,"comment":"读得很响亮！"}'}}]}`。
- [ ] 导入 `dist-packs/chendu-g1.zip`；设置页填假密钥 `sk-test`，"测试"按钮显示"密钥可用 ✓"。
- [ ] 进入《咏鹅》朗读页。无头 Chrome 拿不到麦克风，所以通过页面上下文直接调用打分：`import('/src/lib/scorer.js')` 前先 `saveRecording` 一条录音（blob 用真人范读 mp3：从 IndexedDB `audio` 里取 `piece.audio`），再调用 `scoreRecording`，确认 DB 里写入了 score（score/stars/comment）。
- [ ] 对朗读页：用 `page.evaluate` 触发同样流程不方便时，可在 Reader 暴露的路径之外验证 UI：打开录音管理，确认显示星级、分数、评语；点"重新打分"后仍显示分数；把对话接口改成返回 401，再点"重新打分"，弹出"打分密钥不对"。
- [ ] 截图保存到 `/tmp/claude-501/scoresmoke/`，报告每步 PASS/FAIL 和控制台错误。

（朗读页分数卡和标字的验证在 Task 9 用真实录音文件走一遍。）

---

### Task 9: 真实接口端到端（控制者执行）

- [ ] 由控制者用环境变量 `DS_KEY` 运行：在浏览器里导入 g1 和英语包，设置页填入密钥（运行时从环境变量注入，不写文件），把真人范读音频当作"孩子录音"走 `scoreRecording`：语文《咏鹅》、英语 *Apple Apple I Love You*。预期：分数 ≥ 90、无漏读（真人范读）。再用剪掉一半的音频验证漏读能被标出。
- [ ] 跑完关闭服务器；确认 `git grep -n "sk-"` 在 `app/` 下没有任何密钥。
