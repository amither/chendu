import { getDB } from './db.js'
import { countChars } from './highlight.js'
import {
  tokensFor, buildMessages, parseResult, referenceRate, computeScore,
  buildJudgeMessages, parseJudge, fallbackComment,
} from './scoring.js'
import { heardTokens, alignTokens } from './align.js'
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

// Fast: the code aligns the reading with the text (instant, deterministic);
// the model, without thinking, only decides which misreads are really the
// recognizer mishearing and writes the comment (~1 s). If it can't, the
// reading is still scored, with a template comment.
async function judgeFast(piece, tokens, text, chat, key) {
  const heard = heardTokens(piece.subject, text)
  const aligned = alignTokens(tokens, heard, piece.subject)
  const candidates = aligned.wrong.map((w) => w.i)
  let forgive = []
  let comment = ''
  if (candidates.length || aligned.missed.length) {
    try {
      const messages = buildJudgeMessages(piece, tokens, aligned, heard)
      ;({ forgive, comment } = parseJudge(await chat(key, messages, { thinking: false }), candidates))
    } catch {
      forgive = []
    }
  }
  const wrong = candidates.filter((i) => !forgive.includes(i))
  // A model comment about a spot it just forgave would contradict a clean score.
  const clean = !wrong.length && !aligned.missed.length
  return {
    wrong, missed: aligned.missed, extra: aligned.extra, forgiven: forgive,
    comment: !clean && comment ? comment : fallbackComment(tokens, wrong, aligned.missed),
  }
}

// Precise: the model, thinking, does the alignment too (10–30 s).
async function judgePrecise(piece, tokens, text, chat, key) {
  const messages = buildMessages(piece, tokens, text)
  for (let attempt = 0; ; attempt++) {
    try {
      return parseResult(await chat(key, messages), tokens.length)
    } catch (e) {
      if (e instanceof ScoringError) throw e
      if (attempt >= 1) throw new ScoringError('bad', e.message)
    }
  }
}

// A dropped connection or a busy server usually works the second time.
const TRANSIENT = new Set(['network', 'timeout', 'server'])
async function retryOnce(fn) {
  try {
    return await fn()
  } catch (e) {
    if (!(e instanceof ScoringError) || !TRANSIENT.has(e.kind)) throw e
    return fn()
  }
}

export async function scoreRecording(rec, piece, key, deps = {}) {
  const {
    toWav = blobToWav, asr = transcribe, chat = chatJSON, referenceSeconds: refSecs = referenceSeconds,
    mode = 'fast',
  } = deps
  if (!(rec.blob?.size > 1000)) throw new ScoringError('short', '录音是空的')
  let converted
  try {
    converted = await toWav(rec.blob)
  } catch (e) {
    throw new ScoringError('decode', e.message)
  }
  const { wav, seconds } = converted
  if (!(seconds >= 1)) throw new ScoringError('short', '录音太短')
  const tokens = tokensFor(piece)
  if (!tokens.length) throw new ScoringError('bad', '没有可打分的内容')
  const { text, durationMs } = await retryOnce(() => asr(key, wav))
  if (!text) throw new ScoringError('short', '没有识别到声音')

  const result = mode === 'precise'
    ? await judgePrecise(piece, tokens, text, chat, key)
    : await judgeFast(piece, tokens, text, chat, key)

  const n = tokens.length
  const lead = piece.subject === 'cn' ? countChars(`${piece.title}${piece.author ?? ''}${piece.dynasty ?? ''}`) : 0
  const rate = (n + lead) / ((durationMs || seconds * 1000) / 1000)
  const refRate = referenceRate(piece.subject, n + lead, await refSecs(piece))
  const score = {
    ...result,
    ...computeScore({ n, ...result, rate, refRate }),
    n, recognized: text, rate, refRate, mode: mode === 'precise' ? 'precise' : 'fast', scoredAt: Date.now(),
  }
  await saveScore(rec.id, score)
  return score
}
