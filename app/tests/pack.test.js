import { test, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { zipSync, strToU8 } from 'fflate'
import { getDB, resetDB } from '../src/lib/db.js'
import { validatePack, importPack } from '../src/lib/pack.js'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  resetDB()
})

const manifest = { id: 'g1', version: 1, title: 't', plans: ['cn-7'] }
const plan = { id: 'cn-7', subject: 'cn', title: '一年级上', order: 0,
  weeks: [{ week: 1, days: [{ day: 1, items: [{ pieceId: 'cn-1', times: 2 }] }] }] }
const piece = { id: 'cn-1', subject: 'cn', title: '咏鹅', lines: [{ chars: [{ c: '鹅', p: 'é' }] }], audio: 'audio/a.mp3' }

function zip(files) {
  const entries = {}
  for (const [name, v] of Object.entries(files)) {
    entries[name] = typeof v === 'string' ? strToU8(v) : [v, { level: 0 }]
  }
  return new Blob([zipSync(entries)])
}

const good = () => zip({
  'manifest.json': JSON.stringify(manifest),
  'plans/cn-7.json': JSON.stringify(plan),
  'pieces/cn-1.json': JSON.stringify(piece),
  'audio/a.mp3': new Uint8Array(1000).fill(1),
})

test('validatePack accepts a consistent pack', () => {
  expect(() => validatePack(manifest, { 'cn-7': plan }, { 'cn-1': piece }, new Set(['audio/a.mp3']))).not.toThrow()
})

test('validatePack rejects missing piece and missing audio', () => {
  expect(() => validatePack(manifest, { 'cn-7': plan }, {}, new Set(['audio/a.mp3']))).toThrow(/cn-1/)
  expect(() => validatePack(manifest, { 'cn-7': plan }, { 'cn-1': piece }, new Set())).toThrow(/audio\/a.mp3/)
  expect(() => validatePack({ id: 'x' }, {}, {}, new Set())).toThrow(/manifest/)
})

test('importPack writes everything', async () => {
  const statuses = []
  const m = await importPack(good(), (s) => statuses.push(s))
  expect(m.id).toBe('g1')
  const db = await getDB()
  expect(await db.get('plans', 'cn-7')).toEqual(plan)
  expect(await db.get('pieces', 'cn-1')).toEqual(piece)
  const blob = await db.get('audio', 'audio/a.mp3')
  expect(blob.size).toBe(1000)
  expect(blob.type).toBe('audio/mpeg')
  expect(await db.get('packs', 'g1')).toEqual(manifest)
  expect(statuses.length).toBeGreaterThan(0)
})

test('importPack rolls back audio on invalid pack', async () => {
  const bad = zip({
    'manifest.json': JSON.stringify(manifest),
    'plans/cn-7.json': JSON.stringify(plan),
    'audio/a.mp3': new Uint8Array(10),
  })
  await expect(importPack(bad)).rejects.toThrow(/cn-1/)
  const db = await getDB()
  expect(await db.count('audio')).toBe(0)
  expect(await db.count('plans')).toBe(0)
})

test('re-import keeps progress', async () => {
  await importPack(good())
  const db = await getDB()
  await db.put('progress', { subject: 'cn', planId: 'cn-7', week: 1, day: 1, done: { 0: 1 }, finished: false })
  await importPack(good())
  expect((await db.get('progress', 'cn')).done).toEqual({ 0: 1 })
})
