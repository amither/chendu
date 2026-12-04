<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAppStore } from '../stores/app.js'
import { importPack } from '../lib/pack.js'
import { dateKey } from '../lib/streak.js'
import { needRefresh, applyUpdate, checkForUpdate, APP_VERSION } from '../lib/sw.js'
import { updateStatus } from '../lib/version.js'
import { loadVoices, voicesFor, voiceQuality } from '../lib/voices.js'
import { createPlayer } from '../lib/player.js'
import { transcribe, messageFor } from '../lib/deepseek.js'
import { encodeWav } from '../lib/wav.js'
import { ttsCacheStats, clearTtsCache } from '../lib/ttscache.js'

const store = useAppStore()
const router = useRouter()

// ---- 朗读声音（没有真人音频时的 TTS）
const QUALITY_LABEL = { premium: '高级', enhanced: '增强', standard: '' }
const SAMPLE = { cn: '小朋友们早上好，我们一起来晨读吧。', en: "Good morning! Let's read together." }
const RATES = [0.6, 0.7, 0.8, 0.9, 1.0]
const voiceLists = ref({ cn: [], en: [] })
const ttsPlayer = createPlayer({ tts: () => store.settings.tts, cloud: (s) => store.cloudTts(s) })
const hasGoodVoice = (s) => voiceLists.value[s].some((v) => voiceQuality(v) !== 'standard')
async function refreshVoices() {
  const all = await loadVoices()
  voiceLists.value = { cn: voicesFor(all, 'cn'), en: voicesFor(all, 'en') }
}
async function setTts(subject, key, value) {
  const tts = { ...store.settings.tts, [subject]: { ...store.settings.tts[subject], [key]: value } }
  await store.setSetting('tts', tts)
}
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
onUnmounted(() => ttsPlayer.dispose())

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

// ---- 版本和更新
const checking = ref(false)
const updateMsg = ref(null)
async function checkUpdate() {
  checking.value = true
  updateMsg.value = null
  try {
    const latest = await checkForUpdate()
    updateMsg.value = updateStatus({ current: APP_VERSION, latest, needRefresh: needRefresh.value })
  } finally {
    checking.value = false
  }
}
const NAMES = { cn: '语文', en: '英语' }

// ---- 导入内容包
const importStatus = ref('')
const importing = ref(false)
async function onPack(e) {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file) return
  importing.value = true
  try {
    const m = await importPack(file, (s) => (importStatus.value = s))
    await store.load()
    resetPicks()
    await refreshStorage()
    importStatus.value = `导入成功：${m.title}`
  } catch (err) {
    importStatus.value = `导入失败：${err.message}`
  } finally {
    importing.value = false
  }
}

// ---- 计划和位置
const picks = ref({})
function resetPicks() {
  for (const s of ['cn', 'en']) {
    const p = store.progress[s]
    if (p) picks.value[s] = { planId: p.planId, week: p.week, day: p.day }
  }
}
const weeksOf = (s) => store.plans[picks.value[s].planId]?.weeks ?? []
const daysOf = (s) => weeksOf(s).find((w) => w.week === picks.value[s].week)?.days ?? []
function onPlanChange(s) {
  const w = weeksOf(s)[0]
  if (!w?.days?.length) return
  picks.value[s].week = w.week
  picks.value[s].day = w.days[0].day
}
function onWeekChange(s) {
  picks.value[s].day = daysOf(s)[0].day
}
async function savePlan(s) {
  const { planId, week, day } = picks.value[s]
  if (!confirm(`把${NAMES[s]}进度改到「${store.plans[planId].title} 第 ${week} 周第 ${day} 天」？当天已读遍数会清零。`)) return
  try {
    await store.setPlan(s, planId, week, day)
  } catch (err) {
    alert(err.message)
  }
}

// ---- 打卡日历
const month = ref(dateKey().slice(0, 7))
const calendar = computed(() => {
  const [y, m] = month.value.split('-').map(Number)
  const first = new Date(y, m - 1, 1)
  const days = new Date(y, m, 0).getDate()
  const cells = Array((first.getDay() + 6) % 7).fill(null)
  for (let d = 1; d <= days; d++) {
    const key = `${month.value}-${String(d).padStart(2, '0')}`
    cells.push({ d, entry: store.checkins[key] })
  }
  return cells
})
function shiftMonth(n) {
  const [y, m] = month.value.split('-').map(Number)
  month.value = dateKey(new Date(y, m - 1 + n, 1)).slice(0, 7)
}

// ---- 备份
const backupStatus = ref('')
async function exportBackup() {
  const name = `chendu-backup-${dateKey()}.json`
  const json = JSON.stringify(store.exportBackup())
  const file = new File([json], name, { type: 'application/json' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
    } catch (err) {
      if (err?.name !== 'AbortError') backupStatus.value = `导出失败：${err.message}`
    }
    return
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
async function onBackup(e) {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file) return
  importing.value = true
  try {
    await store.importBackup(JSON.parse(await file.text()))
    resetPicks()
    backupStatus.value = '已恢复进度和打卡'
  } catch (err) {
    backupStatus.value = err instanceof SyntaxError ? '恢复失败：备份文件格式不对' : `恢复失败：${err.message}`
  } finally {
    importing.value = false
  }
}

// ---- 存储
const storage = ref({ persisted: null, usageMB: 0 })
async function refreshStorage() {
  const est = await navigator.storage?.estimate?.()
  storage.value = {
    persisted: await navigator.storage?.persisted?.(),
    usageMB: est ? Math.round(est.usage / 1e6) : 0,
  }
}
onMounted(() => {
  resetPicks()
  refreshVoices()
  refreshStorage()
  refreshTtsCache()
})
</script>

<template>
  <main class="page settings">
    <div class="topbar">
      <button @click="router.push('/')">← 返回</button>
      <h1>家长设置</h1>
    </div>

    <section class="card">
      <h2>版本</h2>
      <p>当前版本 <b>{{ APP_VERSION }}</b></p>
      <div class="row">
        <button :disabled="checking" @click="checkUpdate">{{ checking ? '检查中…' : '检查更新' }}</button>
        <button v-if="needRefresh" class="primary" @click="applyUpdate()">立即更新</button>
      </div>
      <p v-if="updateMsg" :class="{ warn: updateMsg.kind === 'offline' }">{{ updateMsg.text }}</p>
      <p v-else-if="needRefresh">发现新版本，点"立即更新"后 App 会重新打开。</p>
    </section>

    <section class="card">
      <h2>导入内容包</h2>
      <p class="muted">从"文件"App 选择 chendu-g1.zip 或 chendu-text.zip。重新导入同一个包会更新内容，不影响进度和录音。</p>
      <input type="file" accept=".zip,application/zip" :disabled="importing" @change="onPack" />
      <p>{{ importStatus }}</p>
    </section>

    <section class="card" v-for="s in ['cn', 'en']" :key="s">
      <h2>{{ NAMES[s] }}进度 <button v-if="picks[s]" class="plan-btn" @click="router.push(`/plan/${s}`)">📋 查看每周计划</button></h2>
      <p v-if="!picks[s]" class="muted">还没有{{ NAMES[s] }}内容。</p>
      <div v-else class="row">
        <select v-model="picks[s].planId" @change="onPlanChange(s)">
          <option v-for="p in store.plansFor(s)" :key="p.id" :value="p.id">{{ p.title }}</option>
        </select>
        <select v-model.number="picks[s].week" @change="onWeekChange(s)">
          <option v-for="w in weeksOf(s)" :key="w.week" :value="w.week">第 {{ w.week }} 周</option>
        </select>
        <select v-model.number="picks[s].day">
          <option v-for="d in daysOf(s)" :key="d.day" :value="d.day">第 {{ d.day }} 天</option>
        </select>
        <button class="primary" @click="savePlan(s)">保存</button>
      </div>
    </section>

    <section class="card">
      <h2>朗读声音</h2>
      <p class="muted">"听范读"用的声音。一到四年级语文和英语带真人朗读，可以选择保留真人朗读，或全部换成 DeepSeek；五、六年级语文没有真人朗读。</p>
      <div v-for="s in ['cn', 'en']" :key="s" class="row tts-row">
        <strong>{{ NAMES[s] }}</strong>
        <select :value="store.settings.tts[s].engine" @change="setTts(s, 'engine', $event.target.value)">
          <option value="system">真人朗读 / iPad 系统语音</option>
          <option value="deepseek">DeepSeek 朗读</option>
        </select>
        <template v-if="store.settings.tts[s].engine === 'deepseek'">
          <select :value="store.settings.tts[s].dsVoice" @change="setTts(s, 'dsVoice', $event.target.value)">
            <option v-for="v in DS_VOICES" :key="v.id" :value="v.id">{{ v.label }}</option>
          </select>
          <select :value="store.settings.tts[s].preferReal ? 'real' : 'all'"
                  @change="setTts(s, 'preferReal', $event.target.value === 'real')">
            <option value="real">有真人朗读时用真人</option>
            <option value="all">全部用 DeepSeek</option>
          </select>
        </template>
        <template v-else>
          <select :value="store.settings.tts[s].voiceURI" @change="setTts(s, 'voiceURI', $event.target.value)">
            <option value="">自动选择最好的</option>
            <option v-for="v in voiceLists[s]" :key="v.voiceURI" :value="v.voiceURI">
              {{ v.name }}{{ QUALITY_LABEL[voiceQuality(v)] ? `（${QUALITY_LABEL[voiceQuality(v)]}）` : '' }} · {{ v.lang }}
            </option>
          </select>
          <select :value="store.settings.tts[s].rate" @change="setTts(s, 'rate', Number($event.target.value))">
            <option v-for="r in RATES" :key="r" :value="r">语速 {{ r }}</option>
          </select>
        </template>
        <button @click="ttsPlayer.sample(SAMPLE[s], s).then(refreshTtsCache)">试听</button>
      </div>
      <p v-for="s in ['cn', 'en']" :key="'hint-' + s" v-show="store.settings.tts[s].engine === 'system' && !hasGoodVoice(s)" class="warn">
        {{ NAMES[s] }}还没有"增强"或"高级"语音，听起来会比较生硬。可以在 iPad「设置 → 辅助功能 → 朗读内容 → 声音 → {{ s === 'cn' ? '中文' : '英语' }}」里下载带"增强"或"高级"字样的声音，下载后回到这里重新打开设置。
      </p>
      <p v-if="['cn', 'en'].some((s) => store.settings.tts[s].engine === 'deepseek') && !store.settings.scoring.key" class="warn">
        DeepSeek 朗读要用下面「录音打分」里的密钥，还没填时会用 iPad 系统语音。
      </p>
      <p class="muted">
        DeepSeek 朗读需要联网，生成过的会存在这台 iPad 上，再读不花钱、不用网。缓存：{{ ttsCache.count }} 段，{{ (ttsCache.bytes / 1e6).toFixed(1) }} MB
        <button v-if="ttsCache.count" class="small" @click="clearCache">清空</button>
      </p>
    </section>

    <section class="card">
      <h2>读书卡片</h2>
      <p class="muted">坚持打卡的奖励：每连续打卡满几天，就必定抽到一张人物卡（普通 50%、稀有 30%、传说 20%）。其他日子只加星星，不发卡。</p>
      <div class="row">
        <label class="check">
          <input type="checkbox" :checked="store.settings.cards.enabled"
                 @change="store.setSetting('cards', { ...store.settings.cards, enabled: $event.target.checked })" />
          开启卡片奖励
        </label>
        <label class="check">
          每连续
          <input class="days" type="number" inputmode="numeric" min="1" max="60"
                 :value="store.settings.cards.everyDays"
                 @change="store.setSetting('cards', { ...store.settings.cards, everyDays: Math.min(60, Math.max(1, Number($event.target.value) || 7)) })" />
          天发一张卡
        </label>
        <button @click="router.push('/cards')">🎴 查看图鉴</button>
      </div>
      <p class="muted">语文和英语各算各的：哪一科连续满 {{ store.settings.cards.everyDays }} 天，就在那一科打卡时发卡。</p>
    </section>

    <section class="card">
      <h2>录音打分</h2>
      <p class="muted">孩子每录一遍，用 DeepSeek 识别录音并打分（只作鼓励，不影响进度）。录音会上传到 DeepSeek；密钥只保存在这台 iPad 上，不会出现在备份里。</p>
      <div class="row">
        <input class="key" type="password" autocomplete="off" placeholder="DeepSeek API 密钥 sk-…"
               :value="store.settings.scoring.key" @input="setScoring('key', $event.target.value.trim())" />
        <label class="check">
          <input type="checkbox" :checked="store.settings.scoring.auto" @change="setScoring('auto', $event.target.checked)" />
          录完自动打分
        </label>
        <button :disabled="!store.settings.scoring.key || testing" @click="testScoring">{{ testing ? '测试中…' : '测试' }}</button>
      </div>
      <div class="row">
        <label for="score-mode">打分方式</label>
        <select id="score-mode" :value="store.settings.scoring.mode" @change="setScoring('mode', $event.target.value)">
          <option value="fast">快速：几秒出结果（推荐）</option>
          <option value="precise">精准：模型逐字判断，约 10–30 秒</option>
        </select>
      </div>
      <p class="muted">快速：先由程序把朗读和课文逐字对照，再让模型看一眼可疑的字并写评语；模型暂时连不上时照样出分数。精准：全部交给模型思考，较慢，偶尔更会判断生僻字。</p>
      <p v-if="scoringMsg">{{ scoringMsg }}</p>
    </section>

    <section class="card">
      <h2>打卡日历</h2>
      <div class="row">
        <button @click="shiftMonth(-1)">‹</button>
        <strong>{{ month }}</strong>
        <button @click="shiftMonth(1)">›</button>
      </div>
      <div class="cal">
        <span v-for="w in ['一','二','三','四','五','六','日']" :key="w" class="muted">{{ w }}</span>
        <span v-for="(c, i) in calendar" :key="i" class="cell">
          <template v-if="c">
            <b>{{ c.d }}</b>
            <small>{{ [c.entry?.cn && '语⭐', c.entry?.en && '英⭐'].filter(Boolean).join(' ') }}</small>
          </template>
        </span>
      </div>
    </section>

    <section class="card">
      <h2>录音</h2>
      <button @click="router.push('/recordings')">录音管理 →</button>
    </section>

    <section class="card">
      <h2>备份进度和打卡</h2>
      <p class="muted">备份不包含录音和内容包。</p>
      <div class="row">
        <button @click="exportBackup">导出备份</button>
        <label class="file-btn">导入备份<input type="file" accept=".json,application/json" :disabled="importing" @change="onBackup" /></label>
      </div>
      <p>{{ backupStatus }}</p>
    </section>

    <section class="card">
      <h2>存储</h2>
      <p>已用约 {{ storage.usageMB }} MB</p>
      <p v-if="storage.persisted === false" class="warn">
        尚未获得持久存储，iPad 空间不足时数据可能被系统清理。请先把 App 添加到主屏幕，再从主屏幕打开并导入一次内容包。
      </p>
    </section>
  </main>
</template>

<style scoped>
.settings section { margin-bottom: 24px; font-size: 22px; }
h2 { margin-top: 0; }
.plan-btn { min-height: 48px; font-size: 18px; padding: 8px 16px; margin-left: 12px; vertical-align: middle; }
.row { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; }
select, input[type=file] { font-size: 22px; padding: 12px; border-radius: 12px; }
.cal { display: grid; grid-template-columns: repeat(7, 1fr); gap: 8px; margin-top: 16px; text-align: center; }
.cell { min-height: 64px; background: var(--bg); border-radius: 12px; display: flex; flex-direction: column; justify-content: center; }
.file-btn { position: relative; padding: 16px 24px; background: var(--card); border-radius: 20px; box-shadow: 0 2px 6px rgba(0,0,0,.08); }
.file-btn input { position: absolute; opacity: 0; width: 1px; height: 1px; overflow: hidden; }
.warn { color: #c0392b; }
.tts-row { margin-bottom: 12px; }
.small { min-height: 40px; font-size: 16px; padding: 6px 14px; margin-left: 8px; }
.tts-row strong { width: 48px; }
.key { font-size: 20px; padding: 12px; border-radius: 12px; border: 1px solid #ddd; min-width: 360px; }
.check { display: flex; align-items: center; gap: 8px; }
.check input[type="checkbox"] { width: 24px; height: 24px; }
.days {
  width: 110px; height: 56px; font-size: 26px; font-weight: 600;
  padding: 8px 12px; border-radius: 14px; border: 2px solid var(--accent);
  background: var(--card); text-align: center;
  /* iPad Safari draws number inputs with its own tiny spinner; hide it. */
  -webkit-appearance: none; appearance: textfield;
}
.days::-webkit-inner-spin-button, .days::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
</style>
