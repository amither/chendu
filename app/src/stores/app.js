import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getDB } from '../lib/db.js'
import { newProgress, recordRead, dayItems } from '../lib/progress.js'
import { dateKey, markCheckin, streak, starCount } from '../lib/streak.js'

// Reactive proxies can't be structured-cloned into IndexedDB.
const plain = (o) => JSON.parse(JSON.stringify(o))
const SUBJECTS = ['cn', 'en']

export const useAppStore = defineStore('app', () => {
  const plans = ref({})
  const progress = ref({})
  const checkins = ref({})
  const settings = ref({ pinyin: true })
  const loaded = ref(false)
  const pieceCache = new Map()

  async function load() {
    const db = await getDB()
    plans.value = Object.fromEntries((await db.getAll('plans')).map((p) => [p.id, p]))
    progress.value = Object.fromEntries((await db.getAll('progress')).map((p) => [p.subject, p]))
    checkins.value = Object.fromEntries((await db.getAll('checkins')).map((c) => [c.date, c]))
    settings.value = { pinyin: true, ...((await db.get('settings', 'app')) ?? {}) }
    pieceCache.clear()
    for (const subject of SUBJECTS) {
      const p = progress.value[subject]
      // Reset when the plan is gone or a re-import changed its weeks so the
      // saved position no longer exists.
      if (!p || !plans.value[p.planId] || !dayItems(plans.value[p.planId], p.week, p.day).length) {
        const first = plansFor(subject)[0]
        if (first) await setPlan(subject, first.id)
      }
    }
    loaded.value = true
  }

  function plansFor(subject) {
    return Object.values(plans.value)
      .filter((p) => p.subject === subject)
      .sort((a, b) => a.order - b.order)
  }

  async function saveProgress(p) {
    progress.value[p.subject] = p
    await (await getDB()).put('progress', plain(p))
  }

  async function setPlan(subject, planId, week, day) {
    const p = newProgress(subject, plans.value[planId])
    if (week) Object.assign(p, { week, day })
    await saveProgress(p)
  }

  function todayItems(subject) {
    const p = progress.value[subject]
    return p ? dayItems(plans.value[p.planId], p.week, p.day) : []
  }

  async function getPiece(id) {
    if (!pieceCache.has(id)) pieceCache.set(id, await (await getDB()).get('pieces', id))
    return pieceCache.get(id)
  }

  async function read(subject, index) {
    const p = progress.value[subject]
    const { progress: next, dayComplete } = recordRead(plain(p), plans.value[p.planId], index)
    await saveProgress(next)
    if (dayComplete) {
      const today = dateKey()
      const entry = markCheckin(checkins.value[today], today, subject)
      checkins.value[today] = entry
      await (await getDB()).put('checkins', plain(entry))
    }
    return { dayComplete, finished: next.finished }
  }

  const streakOf = (subject) => streak(checkins.value, subject, dateKey())
  const stars = () => starCount(checkins.value)
  const todayEntry = () => checkins.value[dateKey()]

  async function setSetting(key, value) {
    settings.value[key] = value
    await (await getDB()).put('settings', plain(settings.value), 'app')
  }

  function exportBackup() {
    return plain({
      version: 1,
      progress: Object.values(progress.value),
      checkins: Object.values(checkins.value),
      settings: settings.value,
    })
  }

  async function importBackup(backup) {
    if (backup?.version !== 1) throw new Error('备份文件格式不对')
    const db = await getDB()
    const tx = db.transaction(['progress', 'checkins', 'settings'], 'readwrite')
    await tx.objectStore('progress').clear()
    await tx.objectStore('checkins').clear()
    for (const p of backup.progress) tx.objectStore('progress').put(p)
    for (const c of backup.checkins) tx.objectStore('checkins').put(c)
    tx.objectStore('settings').put(backup.settings ?? {}, 'app')
    await tx.done
    await load()
  }

  return {
    plans, progress, checkins, settings, loaded,
    load, plansFor, setPlan, todayItems, getPiece, read, streakOf, stars, todayEntry,
    setSetting, exportBackup, importBackup,
  }
})
