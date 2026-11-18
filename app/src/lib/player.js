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
