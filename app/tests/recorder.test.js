import { test, expect, vi, beforeEach, afterEach } from 'vitest'

class FakeRecorder {
  static isTypeSupported(t) { return t === 'audio/mp4' }
  constructor(stream, opts) {
    this.stream = stream
    this.mimeType = opts?.mimeType ?? ''
    this.state = 'inactive'
    this.deaf = FakeRecorder.deaf
  }
  start() { this.state = 'recording' }
  requestData() { this.ondataavailable?.({ data: new Blob(['x']) }) }
  stop() {
    this.state = 'inactive'
    if (this.deaf) return // iOS: stop() that never fires ondataavailable/onstop
    this.ondataavailable?.({ data: new Blob(['x']) })
    this.onstop?.()
  }
}

function fakeStream() {
  const tracks = [{ readyState: 'live', stop() { this.readyState = 'ended' } }]
  return { tracks, getTracks: () => tracks }
}

// Fresh module state per test: the recorder keeps the microphone stream at
// module level.
async function setup({ deny = false, deaf = false } = {}) {
  vi.resetModules()
  FakeRecorder.deaf = deaf
  const streams = []
  const gum = vi.fn(async () => {
    if (deny) throw Object.assign(new Error('denied'), { name: 'NotAllowedError' })
    const s = fakeStream()
    streams.push(s)
    return s
  })
  const listeners = {}
  const doc = { visibilityState: 'visible', addEventListener: (ev, fn) => { listeners[ev] = fn } }
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: gum } })
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  vi.stubGlobal('document', doc)
  const mod = await import('../src/lib/recorder.js')
  const hide = () => { doc.visibilityState = 'hidden'; listeners.visibilitychange() }
  return { ...mod, gum, streams, hide }
}

const live = (s) => s.tracks.every((t) => t.readyState === 'live')

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('consecutive recordings share one microphone stream (one permission prompt)', async () => {
  const { startRecording, gum, streams } = await setup()
  const a = await startRecording()
  const first = await a.stop()
  expect(first.blob.type).toBe('audio/mp4')
  const b = await startRecording()
  await b.stop()
  const c = await startRecording()
  await c.stop()
  expect(gum).toHaveBeenCalledTimes(1)
  expect(live(streams[0])).toBe(true) // kept open between recordings
})

test('the stream is released after the idle period, and asked for again next time', async () => {
  const { startRecording, gum, streams } = await setup()
  await (await startRecording()).stop()
  vi.advanceTimersByTime(3 * 60 * 1000 - 1)
  expect(live(streams[0])).toBe(true)
  vi.advanceTimersByTime(2)
  expect(live(streams[0])).toBe(false)
  await (await startRecording()).stop()
  expect(gum).toHaveBeenCalledTimes(2)
})

test('recording again inside the idle window restarts the countdown', async () => {
  const { startRecording, gum, streams } = await setup()
  await (await startRecording()).stop()
  vi.advanceTimersByTime(2 * 60 * 1000)
  await (await startRecording()).stop()
  vi.advanceTimersByTime(2 * 60 * 1000)
  expect(live(streams[0])).toBe(true)
  expect(gum).toHaveBeenCalledTimes(1)
})

test('a stream the system ended (call, background) is replaced', async () => {
  const { startRecording, gum, streams } = await setup()
  await (await startRecording()).stop()
  streams[0].tracks[0].readyState = 'ended'
  await (await startRecording()).stop()
  expect(gum).toHaveBeenCalledTimes(2)
  expect(live(streams[1])).toBe(true)
})

test('permission denied rejects and is retried next time', async () => {
  const { startRecording, gum } = await setup({ deny: true })
  await expect(startRecording()).rejects.toMatchObject({ name: 'NotAllowedError' })
  await expect(startRecording()).rejects.toMatchObject({ name: 'NotAllowedError' })
  expect(gum).toHaveBeenCalledTimes(2)
})

test('releaseMic stops the microphone at once', async () => {
  const { startRecording, releaseMic, streams } = await setup()
  await (await startRecording()).stop()
  releaseMic()
  expect(live(streams[0])).toBe(false)
})

test('hiding the page releases the microphone, but never during a recording', async () => {
  const { startRecording, hide, streams } = await setup()
  const rec = await startRecording()
  hide()
  expect(live(streams[0])).toBe(true)
  await rec.stop()
  expect(live(streams[0])).toBe(true)
  hide()
  expect(live(streams[0])).toBe(false)
})

test('stop() can be called twice and returns the same recording', async () => {
  const { startRecording } = await setup()
  const rec = await startRecording()
  const [a, b] = await Promise.all([rec.stop(), rec.stop()])
  expect(a).toBe(b)
})

test('a stop() that iOS never acknowledges still resolves and frees the microphone', async () => {
  const { startRecording, streams } = await setup({ deaf: true })
  const rec = await startRecording()
  const p = rec.stop()
  vi.advanceTimersByTime(1500) // the watchdog, since onstop never fires
  const { blob } = await p
  expect(blob.type).toBe('audio/mp4') // flushed by requestData()
  vi.advanceTimersByTime(3 * 60 * 1000 + 1)
  expect(live(streams[0])).toBe(false) // active reached 0, so idle release ran
})
