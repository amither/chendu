import { test, expect, beforeEach, vi } from 'vitest'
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

// The app reads its cards from the resource pack (public/cards/manifest.json).
// Tests serve a small stand-in pack through the same loader.
const PACK = { cards: [
  { id: 'common/哪吒', name: '哪吒', rarity: 'common', img: 'cards/common/哪吒.jpg' },
  { id: 'common/土地公', name: '土地公', rarity: 'common', img: 'cards/common/土地公.jpg' },
  { id: 'rare/唐僧', name: '唐僧', rarity: 'rare', img: 'cards/rare/唐僧.jpg' },
  { id: 'legendary/孙悟空', name: '孙悟空', rarity: 'legendary', img: 'cards/legendary/孙悟空.jpg' },
] }

beforeEach(async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => PACK })))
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
  const spy = vi.spyOn(Math, 'random').mockReturnValue(0.99) // legendary
  expect(await s.read('cn', 0)).toMatchObject({ dayComplete: false, finished: false, card: null })
  expect(await s.read('cn', 1)).toMatchObject({ dayComplete: true, finished: false, card: expect.any(Object) })
  spy.mockRestore()
  const today = dateKey()
  expect(s.checkins[today]).toEqual({ date: today, cn: true, en: false })
  expect(s.stars()).toBe(1)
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

test('importBackup rejects a malformed backup and leaves data intact', async () => {
  const s = useAppStore()
  await s.load()
  await s.read('cn', 0)
  await s.read('cn', 1)
  const before = s.exportBackup()
  await expect(s.importBackup({ version: 1, progress: [{}], checkins: [] })).rejects.toThrow('备份文件格式不对')
  await expect(s.importBackup({ ...before, checkins: [{ date: 'x' }] })).rejects.toThrow('备份文件格式不对')
  const again = useAppStore()
  await again.load()
  expect(again.exportBackup()).toEqual(before)
})

test('setPlan rejects a position that does not exist', async () => {
  const s = useAppStore()
  await s.load()
  await expect(s.setPlan('cn', 'cn-31', 5, 5)).rejects.toThrow()
  expect(s.progress.cn).toMatchObject({ planId: 'cn-7', week: 1, day: 1 })
})

test('load drops progress whose plan is gone and has no replacement', async () => {
  const db = await getDB()
  await db.delete('plans', 'en-1')
  await db.put('progress', { subject: 'en', planId: 'en-1', week: 1, day: 1, done: {}, finished: false })
  const s = useAppStore()
  await s.load()
  expect(s.progress.en).toBeUndefined()
  expect(await db.get('progress', 'en')).toBeUndefined()
})

test('scoring settings default, backup leaves the key out, restore keeps the local key', async () => {
  const s = useAppStore()
  await s.load()
  expect(s.settings.scoring).toEqual({ key: '', auto: true, mode: 'fast' })
  await s.setSetting('scoring', { key: 'sk-secret', auto: false })
  const backup = s.exportBackup()
  expect(JSON.stringify(backup)).not.toContain('sk-secret')
  expect(backup.settings.scoring.auto).toBe(false)
  await s.importBackup(backup)
  expect(s.settings.scoring).toEqual({ key: 'sk-secret', auto: false, mode: 'fast' })
})

test('tts engine defaults to system; cloudTts needs deepseek engine and a key', async () => {
  const s = useAppStore()
  await s.load()
  expect(s.settings.tts.cn).toMatchObject({ engine: 'system', dsVoice: 'stella' })
  expect(s.cloudTts('cn')).toBeNull()
  await s.setSetting('tts', { ...s.settings.tts, cn: { ...s.settings.tts.cn, engine: 'deepseek' } })
  expect(s.cloudTts('cn')).toBeNull() // no key yet
  await s.setSetting('scoring', { key: 'sk-x', auto: true })
  expect(s.cloudTts('cn')).toEqual({ key: 'sk-x', voice: 'stella', replaceReal: false })
  expect(s.cloudTts('en')).toBeNull()
})

test('cloudTts says whether DeepSeek also replaces real recordings', async () => {
  const s = useAppStore()
  await s.load()
  expect(s.settings.tts.en.preferReal).toBe(true)
  await s.setSetting('scoring', { key: 'sk-x', auto: true })
  await s.setSetting('tts', { ...s.settings.tts, en: { ...s.settings.tts.en, engine: 'deepseek' } })
  expect(s.cloudTts('en')).toEqual({ key: 'sk-x', voice: 'stella', replaceReal: false })
  await s.setSetting('tts', { ...s.settings.tts, en: { ...s.settings.tts.en, preferReal: false } })
  expect(s.cloudTts('en')).toEqual({ key: 'sk-x', voice: 'stella', replaceReal: true })
  // Without DeepSeek selected the real-recording choice doesn't matter.
  await s.setSetting('tts', { ...s.settings.tts, en: { ...s.settings.tts.en, engine: 'system' } })
  expect(s.cloudTts('en')).toBeNull()
})

test('scoring mode defaults to fast and survives a backup round trip', async () => {
  const s = useAppStore()
  await s.load()
  expect(s.settings.scoring.mode).toBe('fast')
  await s.setSetting('scoring', { ...s.settings.scoring, key: 'sk-secret', mode: 'precise' })
  const backup = s.exportBackup()
  expect(backup.settings.scoring).toMatchObject({ mode: 'precise', key: '' })
  await s.importBackup({ ...backup, settings: { ...backup.settings, scoring: { auto: true } } }) // an older backup
  expect(s.settings.scoring).toMatchObject({ mode: 'fast', key: 'sk-secret' })
})

test('finishing the day draws a card, records it, and reports it for the reveal', async () => {
  const s = useAppStore()
  await s.load()
  const spy = vi.spyOn(Math, 'random')
  spy.mockReturnValue(0) // common, first of that rarity
  expect((await s.read('cn', 0)).card).toBeNull() // mid-day: nothing
  const r1 = await s.read('cn', 1)
  expect(r1.card).toMatchObject({ id: 'common/哪吒', name: '哪吒', isNew: true })
  expect(s.cards['common/哪吒']).toEqual({ count: 1, first: dateKey() })
  expect(s.pendingCard).toMatchObject({ id: 'common/哪吒' })
  s.takeCard()
  expect(s.pendingCard).toBeNull()
  // reload from the database: the collection is kept
  setActivePinia(createPinia())
  const again = useAppStore()
  await again.load()
  expect(again.cards['common/哪吒'].count).toBe(1)
  spy.mockRestore()
})

test('a mid-day read leaves the reveal empty, and duplicates are counted', async () => {
  const s = useAppStore()
  await s.load()
  const spy = vi.spyOn(Math, 'random').mockReturnValue(0.99)
  expect((await s.read('cn', 0)).card).toBeNull() // mid-day reads never draw
  expect(s.pendingCard).toBeNull()
  await s.recordCard({ id: 'legendary/孙悟空', rarity: 'legendary' })
  const dup = await s.recordCard({ id: 'legendary/孙悟空', rarity: 'legendary' })
  expect(s.cards['legendary/孙悟空'].count).toBe(2)
  expect(dup).toMatchObject({ id: 'legendary/孙悟空', isNew: false, count: 2 })
  spy.mockRestore()
})

test('collection progress counts distinct cards', async () => {
  const s = useAppStore()
  await s.load()
  expect(s.cardProgress()).toEqual({ have: 0, total: 4 })
  await s.recordCard({ id: 'common/哪吒', rarity: 'common' })
  await s.recordCard({ id: 'common/哪吒', rarity: 'common' })
  await s.recordCard({ id: 'legendary/孙悟空', rarity: 'legendary' })
  expect(s.cardProgress()).toEqual({ have: 2, total: 4 })
})

test('card drawing follows the setting and can be turned off', async () => {
  const s = useAppStore()
  await s.load()
  const spy = vi.spyOn(Math, 'random').mockReturnValue(0)
  await s.setSetting('cards', { enabled: false })
  await s.read('cn', 0)
  expect((await s.read('cn', 1)).card).toBeNull() // day 1 finished, drawing is off
  await s.setSetting('cards', { enabled: true })
  expect((await s.read('cn', 0)).card).toBeTruthy() // day 2 finished (it has a single item)
  expect(Object.keys(s.cards)).toHaveLength(1)
  spy.mockRestore()
})
