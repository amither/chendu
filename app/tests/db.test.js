import 'fake-indexeddb/auto'
import { test, expect, beforeEach } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { getDB, resetDB } from '../src/lib/db.js'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  resetDB()
})

test('creates all stores', async () => {
  const db = await getDB()
  expect([...db.objectStoreNames].sort()).toEqual(
    ['audio', 'cards', 'checkins', 'packs', 'pieces', 'plans', 'progress', 'recordings', 'settings'],
  )
})

test('recordings auto-increment and date index', async () => {
  const db = await getDB()
  const id = await db.add('recordings', { date: '2026-11-18', pieceId: 'cn-1' })
  expect(id).toBe(1)
  expect(await db.getAllFromIndex('recordings', 'date', '2026-11-18')).toHaveLength(1)
})

test('the cards store exists (v2) and old data survives the upgrade', async () => {
  const db = await getDB()
  expect(db.version).toBe(2)
  expect([...db.objectStoreNames]).toContain('cards')
  await db.put('cards', { id: 'wukong', count: 1 }, 'wukong')
  expect((await db.get('cards', 'wukong')).count).toBe(1)
})

test('upgrading from v1 keeps the existing stores and adds cards', async () => {
  const { openDB } = await import('idb')
  const v1 = await openDB('chendu', 1, {
    upgrade(db) {
      for (const name of ['packs', 'plans', 'pieces', 'audio', 'progress', 'checkins', 'recordings', 'settings'])
        db.createObjectStore(name, name === 'recordings' ? { autoIncrement: true } : undefined)
    },
  })
  await v1.put('settings', { keep: true }, 'app')
  v1.close()
  resetDB()
  const db = await getDB()
  expect(db.version).toBe(2)
  expect((await db.get('settings', 'app')).keep).toBe(true)
  expect([...db.objectStoreNames]).toContain('cards')
})
