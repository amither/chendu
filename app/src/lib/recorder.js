export function recorderSupported() {
  return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
}

// iOS asks for microphone permission on every getUserMedia() call, so the
// stream is kept between recordings and reused: a reading session (several
// pieces, several rounds each) then prompts once instead of once per round.
// It is released after a quiet period, when the page is hidden, or on demand,
// so the microphone indicator doesn't stay on.
const IDLE_MS = 3 * 60 * 1000

let shared = null // the open microphone stream
let idleTimer = null
let active = 0 // recordings in progress

const isLive = (stream) => stream.getTracks().every((t) => t.readyState === 'live')

export function releaseMic() {
  clearTimeout(idleTimer)
  idleTimer = null
  shared?.getTracks().forEach((t) => t.stop())
  shared = null
}

function scheduleRelease() {
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    if (!active) releaseMic()
  }, IDLE_MS)
}

async function micStream() {
  if (shared && isLive(shared)) return shared
  shared = null // ended by the system (phone call, backgrounding): ask again
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  shared = stream
  return stream
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && !active) releaseMic()
  })
}

// Resolves to a handle whose stop() resolves to { blob, durationSec }; calling
// stop() again returns the same result. Rejects (NotAllowedError) if the
// microphone permission is denied.
export async function startRecording() {
  clearTimeout(idleTimer)
  active++
  let stream
  let rec
  try {
    stream = await micStream()
    const mimeType = ['audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t))
    rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
  } catch (e) {
    active--
    if (stream) releaseMic()
    throw e
  }
  const chunks = []
  const started = Date.now()
  let done = false
  let watchdog = null
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  rec.start()
  let result = null
  // Called exactly once, by whichever comes first: the recorder's onstop, or
  // the watchdog below. Decrementing `active` here is what lets the microphone
  // be released — if this never ran, the iOS mic indicator would stay on and
  // the next recording would wait on a promise that never resolves.
  const finish = (resolve) => {
    if (done) return
    done = true
    clearTimeout(watchdog)
    active = Math.max(0, active - 1)
    scheduleRelease()
    resolve({
      blob: new Blob(chunks, { type: rec.mimeType }),
      durationSec: Math.max(1, Math.round((Date.now() - started) / 1000)),
    })
  }
  return {
    stop: () => {
      result ??= new Promise((resolve) => {
        if (rec.state === 'inactive') return finish(resolve)
        rec.onstop = () => finish(resolve)
        // iOS Safari sometimes never fires onstop; flush whatever we have and
        // don't let the recorder (or the microphone) hang if it goes silent.
        try { rec.requestData?.() } catch { /* not all browsers support it */ }
        try { rec.stop() } catch { return finish(resolve) }
        watchdog = setTimeout(() => finish(resolve), 1500)
      })
      return result
    },
  }
}
