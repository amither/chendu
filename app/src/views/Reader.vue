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
