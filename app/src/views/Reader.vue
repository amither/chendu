<script setup>
import { ref, computed, watch, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAppStore } from '../stores/app.js'
import { createPlayer } from '../lib/player.js'
import { recorderSupported, startRecording, releaseMic } from '../lib/recorder.js'
import { saveRecording } from '../lib/recordings.js'
import { dateKey } from '../lib/streak.js'
import PinyinLine from '../components/PinyinLine.vue'
import CardFace from '../components/CardFace.vue'
import { readLocked } from '../lib/piece.js'
import { scoreRecording } from '../lib/scorer.js'
import { messageFor, ttsMessage } from '../lib/deepseek.js'
import { tokensFor, marksFor, splitEnLine } from '../lib/scoring.js'

const props = defineProps({ subject: String, index: Number })
const store = useAppStore()
const router = useRouter()
const ttsError = ref('')
const player = createPlayer({
  tts: () => store.settings.tts,
  cloud: (s) => store.cloudTts(s),
  onTtsError: (e) => { ttsError.value = ttsMessage(e) },
})

const piece = ref(null)
const activeLine = ref(-1)
const playing = ref(false)
const recording = ref(null) // handle from startRecording
const lastRecording = ref(null) // Blob
const micError = ref('')
const micDenied = ref(false)
const celebrate = ref(false)
const revealed = ref(null) // the card drawn on this read, shown after the star
const busy = ref(false)
// 读完一遍 needs a recording made this round (one in progress counts).
const recordedThisRound = ref(false)
const canRecord = recorderSupported()
const locked = computed(() => readLocked({
  hasRecording: recordedThisRound.value || !!recording.value,
  canRecord: canRecord && !micDenied.value,
}))
const starting = ref(false)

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
    const score = await scoreRecording(rec, p, key, { mode: store.settings.scoring.mode })
    if (my === scoreToken) scoring.value = { status: 'done', score }
  } catch (e) {
    if (my === scoreToken) scoring.value = { status: 'error', message: messageFor(e) }
  }
}
let playToken = 0

const items = computed(() => store.todayItems(props.subject))
const item = computed(() => items.value[props.index])
const count = computed(() => store.progress[props.subject]?.done[props.index] ?? 0)

watch(
  () => [props.subject, props.index],
  async () => {
    const idx = props.index
    const subj = props.subject
    stopAll()
    clearScore()
    lastRecording.value = null
    recordedThisRound.value = false
    celebrate.value = false
    revealed.value = null
    micError.value = ''
    ttsError.value = ''
    const it = item.value
    if (!it) {
      piece.value = null
      router.replace(`/day/${subj}`)
      return
    }
    const p = await store.getPiece(it.pieceId)
    if (idx !== props.index || subj !== props.subject) return
    piece.value = p
    // Resolve audio URLs now so the play tap can start audio synchronously
    // (iOS drops the user gesture across an IndexedDB await).
    if (p) await player.prepare(p)
  },
  { immediate: true },
)

function stopAll() {
  playToken++
  player.stop()
  playing.value = false
  activeLine.value = -1
}

async function togglePlay() {
  if (playing.value) return stopAll()
  // Don't await: play() must start inside the tap gesture (iOS).
  if (recording.value) toggleRecord().catch(() => {})
  const my = ++playToken
  playing.value = true
  try {
    await player.play(piece.value, (i) => (activeLine.value = i))
  } finally {
    if (my === playToken) playing.value = false
  }
}

async function toggleRecord() {
  if (recording.value) {
    const { blob, durationSec } = await recording.value.stop()
    recording.value = null
    recordedThisRound.value = true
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
  if (starting.value) return
  stopAll()
  clearScore()
  starting.value = true
  try {
    recording.value = await startRecording()
    micError.value = ''
  } catch (e) {
    if (e?.name === 'NotAllowedError') micDenied.value = true
    micError.value = '没有麦克风权限：请家长到 iPad 设置 → Safari → 麦克风 里允许'
  } finally {
    starting.value = false
  }
}

async function playMine() {
  stopAll()
  const my = ++playToken
  playing.value = true
  try {
    await player.playBlob(lastRecording.value)
  } finally {
    if (my === playToken) playing.value = false
  }
}

async function markRead() {
  if (busy.value || locked.value || !item.value) return
  busy.value = true
  try {
    const times = item.value.times
    const subject = props.subject
    const index = props.index
    stopAll()
    if (recording.value) await toggleRecord()
    const { dayComplete, card } = await store.read(subject, index)
    recordedThisRound.value = false // the next round needs its own recording
    if (card) revealed.value = card
    if (dayComplete || card) {
      if (dayComplete) celebrate.value = true // the star effect, with the card on top
      else revealed.value = card
      return
    }
    const done = store.progress[subject].done
    if ((done[index] ?? 0) >= times) {
      const next = items.value.findIndex((it, i) => (done[i] ?? 0) < it.times)
      if (next >= 0) router.replace(`/read/${subject}/${next}`)
    }
  } finally {
    busy.value = false
  }
}

onUnmounted(() => {
  player.dispose()
  const r = recording.value
  recording.value = null
  if (r && piece.value) {
    const meta = { date: dateKey(), subject: props.subject, pieceId: piece.value.id, round: count.value + 1 }
    r.stop()
      .then(({ blob, durationSec }) => saveRecording({ ...meta, durationSec, blob }))
      .catch(() => {})
      .finally(releaseMic)
  } else if (r) {
    r.stop().catch(() => {}).finally(releaseMic)
  } else {
    releaseMic() // leaving the reader: don't keep the microphone open
  }
})
</script>

<template>
  <main v-if="celebrate" class="page celebrate">
    <div class="star-burst" aria-hidden="true">
      <span v-for="n in 10" :key="n" class="spark" :style="{ '--i': n }">✦</span>
      <span class="ring" />
      <span class="big">⭐</span>
    </div>
    <p>
      {{ subject === 'cn' ? '语文' : '英语' }}今天读完啦，得到一颗星！
      <template v-if="!revealed && store.cardProgress().have < store.cardProgress().total">看看有没有抽到新朋友…</template>
    </p>
    <button v-if="!revealed" class="primary" @click="router.push('/')">回首页</button>
    <div v-else class="reveal">
      <CardFace :card="revealed" big />
      <p class="what">{{ revealed.isNew ? '抽到一张新卡片！' : `又抽到一张，已经有 ${revealed.count} 张啦` }}</p>
      <button class="primary" @click="router.push('/cards')">看图鉴</button>
      <button @click="router.push('/')">回首页</button>
    </div>
  </main>

  <div v-if="!celebrate && revealed" class="card-pop">
    <CardFace :card="revealed" />
    <p class="what">{{ revealed.isNew ? '抽到一张新卡片！' : `又抽到一张（${revealed.count}）` }}</p>
    <button class="primary" @click="revealed = null; store.takeCard()">收下</button>
  </div>

  <main v-else-if="piece && item" class="page reader">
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
          <PinyinLine v-for="(line, i) in piece.lines" :key="i" :line="line" :marks="marks[i]"
                      :show-pinyin="store.settings.pinyin" :active="i === activeLine" />
        </template>
        <template v-else>
          <div v-for="(line, i) in piece.lines" :key="i" class="en-line" :class="{ active: i === activeLine }">
            <p class="en">
              <template v-for="(part, k) in splitEnLine(line.text)" :key="k">
                <span v-if="part.word !== null" :class="marks[i]?.[part.word]">{{ part.text }}</span>
                <template v-else>{{ part.text }}</template>
              </template>
            </p>
            <p class="zh muted">{{ line.translate }}</p>
          </div>
        </template>
      </section>

      <section class="actions">
        <button @click="togglePlay">{{ playing ? '⏹ 停止' : '▶ 听范读' }}</button>
        <button :disabled="!canRecord || micDenied" :class="{ rec: recording }" @click="toggleRecord">
          {{ recording ? '⏺ 录音中…点击结束' : '🎙 录一遍' }}
        </button>
        <button :disabled="!lastRecording" @click="playMine">👂 听我读的</button>
        <button class="primary" :disabled="busy || locked" @click="markRead">
          读完一遍 ✓
        </button>
        <p v-if="locked" class="hint">先点「录一遍」，录了音才能点「读完一遍」</p>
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
        <p v-if="micError" class="error">{{ micError }}</p>
        <p v-if="ttsError" class="error">{{ ttsError }}</p>
      </section>
    </div>
  </main>
</template>

<style scoped>
.reader { display: flex; flex-direction: column; height: calc(100vh - env(safe-area-inset-top) - env(safe-area-inset-bottom)); height: calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom)); overflow: hidden; }
.reader .topbar { flex: none; }
.body { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 260px; gap: 28px; align-items: stretch; }
@media (orientation: portrait) {
  .body { display: flex; flex-direction: column; gap: 16px; }
  .text { flex: 1; min-height: 0; }
  .actions { flex: none; flex-direction: row !important; flex-wrap: wrap; align-self: stretch; }
  .actions button { flex: 1 1 40%; }
  .score-card { flex: 1 1 100%; }
  .card-pop { width: auto; left: 50%; }
}
.text { min-height: 0; overflow-y: auto; }
.meta { font-size: 24px; margin-top: 0; }
.actions { display: flex; flex-direction: column; gap: 18px; align-self: start; }
.actions button { min-height: 88px; font-size: 26px; }
.actions .rec { background: #e8453c; color: #fff; }
.hint { margin: 0; font-size: 18px; color: var(--muted); text-align: center; }
.rounds { font-size: 24px; color: var(--accent); }
.en-line { padding: 8px 14px; border-radius: 16px; margin-bottom: 14px; transition: background .2s; }
.en-line.active { background: var(--accent-soft); }
.en { font-size: 36px; line-height: 1.5; margin: 0; white-space: pre-line; }
.zh { font-size: 22px; margin: 4px 0 0; white-space: pre-line; }
.error { color: #c0392b; font-size: 18px; }
.score-card { background: var(--card); border-radius: 20px; padding: 16px; text-align: center; font-size: 22px; box-shadow: 0 2px 6px rgba(0,0,0,.08); }
.score-card.scoring { color: var(--muted); }
.score-card .stars { font-size: 34px; }
.score-card .num { font-size: 30px; font-weight: 700; color: var(--accent); }
.score-card .comment { font-size: 20px; margin-top: 6px; }
.en span.wrong { color: #d93025; text-decoration: underline wavy #d93025; }
.en span.missed { color: #c4bcb2; }
.celebrate { text-align: center; padding-top: 60px; font-size: 32px; }
.star-burst { position: relative; width: 320px; height: 300px; margin: 0 auto 16px; display: grid; place-items: center; }
.celebrate .big { font-size: 160px; animation: pop-in 0.6s ease-out; }
.celebrate .ring { position: absolute; inset: 40px; border-radius: 50%; border: 6px solid var(--accent); opacity: 0; animation: ring-out 1s ease-out 0.3s; }
.spark { position: absolute; font-size: 34px; color: var(--accent); opacity: 0; animation: spark-fly 1.2s ease-out calc(var(--i) * 60ms) forwards; transform-origin: center; }
.celebrate .reveal { margin-top: 20px; display: flex; flex-direction: column; align-items: center; gap: 14px; }
.celebrate .reveal :deep(.card-face) { animation: pop-in 0.5s ease-out; }
.what { font-size: 24px; margin: 0; }
.card-pop {
  position: fixed; left: calc(50% - 130px); top: 28%;
  width: 260px; padding: 18px; border-radius: 22px;
  background: rgba(255, 255, 255, .97); box-shadow: 0 12px 40px rgba(0, 0, 0, .22);
  display: flex; flex-direction: column; align-items: center; gap: 12px; z-index: 30;
  animation: pop-in 0.45s ease-out;
}
.card-pop :deep(.card-face) { width: 180px; }
.card-pop button { width: 100%; }
@keyframes ring-out { from { opacity: .9; transform: scale(.3); } to { opacity: 0; transform: scale(1.25); } }
@keyframes spark-fly {
  0% { opacity: 1; transform: rotate(calc(var(--i) * 36deg)) translateY(-40px) scale(.6); }
  100% { opacity: 0; transform: rotate(calc(var(--i) * 36deg)) translateY(-170px) scale(1.2); }
}
@keyframes pop-in {
  0% { transform: scale(0.3); opacity: 0; }
  70% { transform: scale(1.1); opacity: 1; }
  100% { transform: scale(1); }
}
</style>
