import { test, expect } from 'vitest'
import { RARITY, RARITY_DIRS, parseManifest, loadDeck, drawFrom, pickCard, recordDraw, groupByRarity } from '../src/lib/cards.js'

// A deck is whatever the resource pack contains; the code knows no character names.
const manifest = {
  version: 1,
  cards: [
    { id: 'legendary/孙悟空', name: '孙悟空', rarity: 'legendary', img: 'cards/legendary/孙悟空.jpg' },
    { id: 'rare/唐僧', name: '唐僧', rarity: 'rare', img: 'cards/rare/唐僧.jpg' },
    { id: 'common/哪吒', name: '哪吒', rarity: 'common', img: 'cards/common/哪吒.jpg' },
    { id: 'common/土地公', name: '土地公', rarity: 'common', img: 'cards/common/土地公.jpg' },
  ],
}
const deck = parseManifest(manifest)
const seq = (...v) => ((i) => () => v[Math.min(i++, v.length - 1)])(0)

test('the three rarities map to the folder names of the resource pack', () => {
  expect(Object.keys(RARITY).sort()).toEqual(['common', 'legendary', 'rare'])
  expect(RARITY_DIRS).toEqual({ 传说: 'legendary', 稀有: 'rare', 普通: 'common' })
})

test('parseManifest keeps only usable entries and never invents names', () => {
  expect(deck).toHaveLength(4)
  expect(deck[0]).toEqual({ id: 'legendary/孙悟空', name: '孙悟空', rarity: 'legendary', img: 'cards/legendary/孙悟空.jpg' })
  const messy = parseManifest({
    cards: [
      { id: 'a', name: 'A', rarity: 'common', img: 'cards/common/a.jpg' },
      { id: 'b', name: 'B', rarity: 'mythic', img: 'x.jpg' }, // unknown rarity
      { id: 'c', rarity: 'rare', img: 'x.jpg' }, // no name
      { id: 'a', name: 'dup', rarity: 'rare', img: 'y.jpg' }, // duplicate id
      'nonsense',
    ],
  })
  expect(messy.map((c) => c.id)).toEqual(['a'])
  expect(parseManifest(null)).toEqual([])
  expect(parseManifest({ cards: 'x' })).toEqual([])
})

test('loadDeck reads the pack manifest, and an empty deck when there is none', async () => {
  let asked
  const ok = async (url) => {
    asked = url
    return { ok: true, json: async () => manifest }
  }
  expect(await loadDeck(ok)).toHaveLength(4)
  expect(asked).toBe('./cards/manifest.json')
  expect(await loadDeck(async () => ({ ok: false }))).toEqual([])
  expect(await loadDeck(async () => { throw new Error('offline') })).toEqual([])
})

test('odds: common 50%, rare 30%, legendary 20%', () => {
  expect(drawFrom(deck, seq(0.0)).rarity).toBe('common')
  expect(drawFrom(deck, seq(0.499)).rarity).toBe('common')
  expect(drawFrom(deck, seq(0.5)).rarity).toBe('rare')
  expect(drawFrom(deck, seq(0.799)).rarity).toBe('rare')
  expect(drawFrom(deck, seq(0.8)).rarity).toBe('legendary')
  expect(drawFrom(deck, seq(0.9999)).rarity).toBe('legendary')
})

test('a pack missing a rarity still draws: the roll falls back to what exists', () => {
  const onlyCommon = parseManifest({ cards: [{ id: 'c/x', name: 'x', rarity: 'common', img: 'a.jpg' }] })
  expect(drawFrom(onlyCommon, seq(0.9999)).id).toBe('c/x') // rolled legendary, got the only card
  const noCommon = deck.filter((c) => c.rarity !== 'common')
  expect(drawFrom(noCommon, seq(0.1)).rarity).toBe('rare') // rolled common → next rarity up
  expect(drawFrom([], seq(0.5))).toBeNull()
})

test('pickCard spreads over the pool of that rarity', () => {
  expect(pickCard(deck, 'common', () => 0).name).toBe('哪吒')
  expect(pickCard(deck, 'common', () => 0.999).name).toBe('土地公')
  expect(pickCard(deck, 'legendary', () => 0.5).name).toBe('孙悟空')
  expect(pickCard(deck, 'rare', () => 0).name).toBe('唐僧')
})

test('groupByRarity lists legendary first and counts what is collected', () => {
  const groups = groupByRarity(deck, { 'common/哪吒': { count: 2 } })
  expect(groups.map((g) => [g.rarity, g.cards.length, g.have])).toEqual([
    ['legendary', 1, 0], ['rare', 1, 0], ['common', 2, 1],
  ])
})

test('recordDraw counts duplicates and keeps the first date', () => {
  expect(recordDraw({}, 'a', '2026-12-04')).toEqual({ a: { count: 1, first: '2026-12-04' } })
  expect(recordDraw({ a: { count: 1, first: '2026-12-01' } }, 'a', '2026-12-04').a)
    .toEqual({ count: 2, first: '2026-12-01' })
})

// ---- cards are earned by consistency, not by chance ----
import { isCardDay } from '../src/lib/cards.js'

test('a card is due on every multiple of the configured streak', () => {
  expect(isCardDay(7, 7)).toBe(true)
  expect(isCardDay(14, 7)).toBe(true)
  expect(isCardDay(21, 7)).toBe(true)
  expect(isCardDay(6, 7)).toBe(false)
  expect(isCardDay(8, 7)).toBe(false)
  expect(isCardDay(3, 3)).toBe(true)
  expect(isCardDay(1, 1)).toBe(true) // every day, if the parent sets it so
  expect(isCardDay(0, 7)).toBe(false) // no streak, no card
})

test('a nonsense interval never drops a card instead of dropping every time', () => {
  expect(isCardDay(7, 0)).toBe(false)
  expect(isCardDay(7, -7)).toBe(false)
  expect(isCardDay(7, NaN)).toBe(false)
  expect(isCardDay(7, 7.9)).toBe(true) // 14 too: multiples of the floor
  expect(isCardDay(14, 7.9)).toBe(true)
})
