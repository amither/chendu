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
  mode: 'precise',
  toWav: async () => ({ wav: new Blob(['w']), seconds: 4 }),
  asr: async () => ({ text: '鹅鹅鹅曲项向天哥', durationMs: 4000 }),
  chat: async () => '{"wrong":[],"missed":[6],"extra":0,"comment":"真棒"}',
  referenceSeconds: async () => null,
  ...over,
})

test('scores and saves the result on the recording', async () => {
  const rec = await seed()
  const s = await scoreRecording(rec, piece, 'sk', deps())
  // n=8, missed 1 → acc 7/8; child rate (8+6)/4s = 3.5/s vs default 2/s → r=1.75 → flu = 1-0.15/1.6 = 0.90625
  // score = 100*(0.7 + 0.18125) = 88
  expect(s).toMatchObject({ n: 8, missed: [6], wrong: [], extra: 0, comment: '真棒', score: 88, stars: 2, rate: 3.5, refRate: 2 })
  expect(s.recognized).toBe('鹅鹅鹅曲项向天哥')
  expect((await (await getDB()).get('recordings', rec.id)).score.score).toBe(88)
})

test('reference rate counts title/author/dynasty for chinese', async () => {
  const rec = await seed()
  const s = await scoreRecording(rec, piece, 'sk', deps({ referenceSeconds: async () => 6 }))
  // (8 + 鹅骆宾王唐代 6) / 6s
  expect(s.refRate).toBeCloseTo(14 / 6)
})

test('nothing to score is rejected', async () => {
  const rec = await seed()
  await expect(scoreRecording(rec, { ...piece, lines: [{ chars: [{ c: '，', p: '' }] }] }, 'sk', deps()))
    .rejects.toMatchObject({ kind: 'bad' })
})

test('retries once on unusable model output, then gives up', async () => {
  const rec = await seed()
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


// ---- fast mode: code aligns, the model judges doubtful words and comments ----
const fast = (over = {}) => deps({ mode: 'fast', ...over })

test('fast: a flawless reading needs no model call and gets a template comment', async () => {
  const rec = await seed()
  let chatCalls = 0
  const s = await scoreRecording(rec, piece, 'sk', fast({
    asr: async () => ({ text: '鹅鹅鹅曲项向天歌', durationMs: 7000 }),
    chat: async () => { chatCalls++; return '{}' },
  }))
  expect(chatCalls).toBe(0)
  expect(s).toMatchObject({ n: 8, wrong: [], missed: [], extra: 0, mode: 'fast', comment: '读得真棒，一个字都没读错！' })
  expect(s.score).toBeGreaterThanOrEqual(90)
})

test('fast: homophones are not errors (pinyin match) and skip the model too', async () => {
  const rec = await seed()
  let chatCalls = 0
  const s = await scoreRecording(rec, piece, 'sk', fast({ chat: async () => { chatCalls++; return '{}' } }))
  // 歌→哥 sounds the same
  expect(chatCalls).toBe(0)
  expect(s).toMatchObject({ wrong: [], missed: [], recognized: '鹅鹅鹅曲项向天哥' })
})

test('fast: misreads go to the model, which may forgive some and writes the comment', async () => {
  const rec = await seed()
  let sent
  const chat = async (_key, messages, opts) => {
    sent = { messages, opts }
    return '{"forgive":[3],"comment":"读得很响亮！"}'
  }
  // 曲→区 (qu vs qu: same), 项→想 (xiang vs xiang: same)... use real differences: 曲→哭, 向→跑
  const s = await scoreRecording(rec, piece, 'sk', fast({
    asr: async () => ({ text: '鹅鹅鹅哭项跑天歌', durationMs: 4000 }), chat }))
  expect(sent.opts).toMatchObject({ thinking: false })
  expect(sent.messages[1].content).toContain('3:曲(qu) 被识别成 哭(ku)')
  expect(sent.messages[1].content).toContain('5:向(xiang) 被识别成 跑(pao)')
  expect(s.wrong).toEqual([5]) // 3 forgiven by the model
  expect(s.forgiven).toEqual([3])
  expect(s.comment).toBe('读得很响亮！')
})

test('fast: skipped text is missed without asking the model what was skipped', async () => {
  const rec = await seed()
  const chat = async () => '{"forgive":[],"comment":"后半句别漏啦"}'
  const s = await scoreRecording(rec, piece, 'sk', fast({ asr: async () => ({ text: '鹅鹅鹅曲项', durationMs: 3000 }), chat }))
  expect(s).toMatchObject({ wrong: [], missed: [5, 6, 7], comment: '后半句别漏啦' })
})

test('fast: when the model fails the result still arrives, with a template comment', async () => {
  const rec = await seed()
  const asr = async () => ({ text: '鹅鹅鹅曲项向', durationMs: 3000 })
  for (const chat of [async () => { throw new ScoringError('timeout', '') }, async () => 'not json', async () => { throw new ScoringError('auth', '') }]) {
    const s = await scoreRecording(rec, piece, 'sk', fast({ asr, chat }))
    expect(s).toMatchObject({ wrong: [], missed: [6, 7], comment: '读得很认真！再注意一下「天歌」就更棒了。' })
  }
})

test('fast: without a mode it defaults to fast, and ASR errors still propagate', async () => {
  const rec = await seed()
  const { mode, ...noMode } = deps()
  const s = await scoreRecording(rec, piece, 'sk', { ...noMode, asr: async () => ({ text: '鹅鹅鹅曲项向天歌', durationMs: 7000 }) })
  expect(s.mode).toBe('fast')
  await expect(scoreRecording(rec, piece, 'sk', fast({ asr: async () => { throw new ScoringError('auth', '') } })))
    .rejects.toMatchObject({ kind: 'auth' })
})

test('precise mode keeps asking the model to align, and records its mode', async () => {
  const rec = await seed()
  const s = await scoreRecording(rec, piece, 'sk', deps())
  expect(s.mode).toBe('precise')
})

test('fast: when the model forgives every doubtful word the comment is the flawless one', async () => {
  const rec = await seed()
  // 向→想 would be homophones; use a real difference the model forgives (后鼻音 style)
  const chat = async () => '{"forgive":[3],"comment":"注意「曲」的读音哦"}'
  const s = await scoreRecording(rec, piece, 'sk', fast({
    asr: async () => ({ text: '鹅鹅鹅哭项向天歌', durationMs: 7000 }), chat }))
  expect(s).toMatchObject({ wrong: [], missed: [], forgiven: [3], comment: '读得真棒，一个字都没读错！' })
})

test('a dropped connection to the recognizer is retried once, then reported as it is', async () => {
  const rec = await seed()
  let calls = 0
  const flaky = async () => {
    if (++calls === 1) throw new ScoringError('network', 'Load failed')
    return { text: '鹅鹅鹅曲项向天歌', durationMs: 4000 }
  }
  await scoreRecording(rec, piece, 'sk', fast({ asr: flaky }))
  expect(calls).toBe(2)
  const down = async () => { calls++; throw new ScoringError('timeout', '') }
  calls = 0
  await expect(scoreRecording(rec, piece, 'sk', fast({ asr: down }))).rejects.toMatchObject({ kind: 'timeout' })
  expect(calls).toBe(2)
  calls = 0
  await expect(scoreRecording(rec, piece, 'sk', fast({ asr: async () => { calls++; throw new ScoringError('auth', '') } })))
    .rejects.toMatchObject({ kind: 'auth' })
  expect(calls).toBe(1) // a wrong key is not worth repeating
})

test('a recording the browser cannot decode says so instead of failing vaguely', async () => {
  const rec = await seed()
  const bad = async () => { throw new DOMException('Unable to decode audio data', 'EncodingError') }
  await expect(scoreRecording(rec, piece, 'sk', fast({ toWav: bad }))).rejects.toMatchObject({ kind: 'decode' })
})
