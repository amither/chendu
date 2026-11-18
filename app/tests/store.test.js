import { test, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { setActivePinia, createPinia } from 'pinia'
import { getDB, resetDB } from '../src/lib/db.js'
import { useAppStore } from '../src/stores/app.js'
import { dateKey } from '../src/lib/streak.js'

const plan = (id, subject, order) => ({
  id, subject, title: id, order,
  weeks: [{ week: 1, days: [
    { day: 1, items: [{ pieceId: 'p1', times: 1 }, { pieceId: 'p2', times: 1 }] },
    { day: 2, items: [{ pieceId: 'p1', times: 1 }] },
  ] }],
})

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory()
  resetDB()
  setActivePinia(createPinia())
  const db = await getDB()
  await db.put('plans', plan('cn-31', 'cn', 1))
  await db.put('plans', plan('cn-7', 'cn', 0))
  await db.put('plans', plan('en-1', 'en', 1))
})

test('load creates default progress on the first plan of each subject', async () => {
  const s = useAppStore()
  await s.load()
  expect(s.progress.cn).toMatchObject({ planId: 'cn-7', week: 1, day: 1 })
  expect(s.progress.en).toMatchObject({ planId: 'en-1' })
  expect(s.plansFor('cn').map((p) => p.id)).toEqual(['cn-7', 'cn-31'])
  expect(s.settings.pinyin).toBe(true)
})

test('read completes the day, checks in, and persists', async () => {
  const s = useAppStore()
  await s.load()
  expect(await s.read('cn', 0)).toEqual({ dayComplete: false, finished: false })
  expect(await s.read('cn', 1)).toEqual({ dayComplete: true, finished: false })
  const today = dateKey()
  expect(s.checkins[today]).toEqual({ date: today, cn: true, en: false, star: false })
  expect(s.streakOf('cn')).toBe(1)
  expect(s.progress.cn).toMatchObject({ week: 1, day: 2, done: {} })

  setActivePinia(createPinia())
  const again = useAppStore()
  await again.load()
  expect(again.progress.cn).toMatchObject({ week: 1, day: 2 })
  expect(again.checkins[today].cn).toBe(true)
})

test('setPlan with position, backup round-trip', async () => {
  const s = useAppStore()
  await s.load()
  await s.setPlan('cn', 'cn-31', 1, 2)
  expect(s.progress.cn).toMatchObject({ planId: 'cn-31', week: 1, day: 2 })
  await s.setSetting('pinyin', false)
  const backup = s.exportBackup()
  await s.importBackup({ ...backup, progress: [], checkins: [] })
  expect(s.progress.cn).toMatchObject({ planId: 'cn-7' })
  await s.importBackup(backup)
  expect(s.progress.cn).toMatchObject({ planId: 'cn-31', day: 2 })
  expect(s.settings.pinyin).toBe(false)
})

test('load resets stale progress whose position no longer exists', async () => {
  const db = await getDB()
  await db.put('progress', { subject: 'cn', planId: 'cn-7', week: 9, day: 9, done: {}, finished: false })
  const s = useAppStore()
  await s.load()
  expect(s.progress.cn).toMatchObject({ planId: 'cn-7', week: 1, day: 1 })
})
