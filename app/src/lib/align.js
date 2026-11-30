import { pinyin } from 'pinyin-pro'
import { toneless } from './scoring.js'

const HAN = /\p{Script=Han}/u
const DIGIT_PY = ['ling', 'yi', 'er', 'san', 'si', 'wu', 'liu', 'qi', 'ba', 'jiu']
const ENGLISH_WORD = /[A-Za-z0-9]+(?:['’][A-Za-z]+)*/g

// What the speech recognizer heard, as comparable units: Chinese characters
// (with toneless pinyin; digits by their reading) or lower-cased English
// words without apostrophes. Anything else (punctuation, other scripts) is
// ignored.
export function heardTokens(subject, text) {
  if (subject === 'en') {
    return (text.match(ENGLISH_WORD) ?? []).map((w) => ({ text: w.toLowerCase().replace(/['’]/g, '') }))
  }
  const tokens = []
  // Read each run of characters as a whole so polyphones get their context.
  for (const m of text.matchAll(/[\p{Script=Han}0-9０-９]+/gu)) {
    const run = [...m[0]]
    const py = pinyin(run.map((c) => (HAN.test(c) ? c : ' ')).join(''), { type: 'array', toneType: 'none' })
    run.forEach((c, k) => {
      if (HAN.test(c)) tokens.push({ text: c, py: toneless(py[k] ?? '') })
      else tokens.push({ text: c, py: DIGIT_PY[c.normalize('NFKC')] })
    })
  }
  return tokens
}

// Cost of lining a reference unit up with a heard one: 0 for the same unit,
// 1 for a different character that sounds the same, MISS otherwise. The tiny
// cost for a homophone makes an identical character win a tie.
const MISS = 1000
const cost = {
  cn: (ref, heard) => (ref.text === heard.text ? 0 : ref.py && ref.py === heard.py ? 1 : MISS),
  en: (ref, heard) => (ref.text.toLowerCase().replace(/['’]/g, '') === heard.text ? 0 : MISS),
}

// Aligns the reference units with what was heard (edit distance where the
// reference must be covered but extra heard units at the very start or end —
// the title and author, a "thank you" — are free). Returns:
//   wrong:  [{ i, heard }]  reference unit i was replaced by heard unit `heard`
//   missed: [i]             reference units that were not read
//   extra:  number          heard units inserted inside the reading
export function alignTokens(ref, heard, subject) {
  const c = cost[subject]
  const n = ref.length
  const m = heard.length
  const W = m + 1
  const dp = new Int32Array((n + 1) * W) // row 0 stays 0: reading may start anywhere
  for (let i = 1; i <= n; i++) {
    dp[i * W] = i * MISS
    for (let j = 1; j <= m; j++) {
      dp[i * W + j] = Math.min(
        dp[(i - 1) * W + j - 1] + c(ref[i - 1], heard[j - 1]),
        dp[(i - 1) * W + j] + MISS,
        dp[i * W + j - 1] + MISS,
      )
    }
  }
  let j = 0
  for (let k = 1; k <= m; k++) if (dp[n * W + k] < dp[n * W + j]) j = k // reading may end anywhere

  const wrong = []
  const missed = []
  let extra = 0
  for (let i = n; i > 0; ) {
    const here = dp[i * W + j]
    const diag = j > 0 ? c(ref[i - 1], heard[j - 1]) : MISS
    if (j > 0 && here === dp[(i - 1) * W + j - 1] + diag) {
      if (diag === MISS) wrong.push({ i: i - 1, heard: j - 1 })
      i--
      j--
    } else if (here === dp[(i - 1) * W + j] + MISS) {
      missed.push(i - 1)
      i--
    } else {
      extra++
      j--
    }
  }
  return { wrong: wrong.reverse(), missed: missed.reverse(), extra }
}
