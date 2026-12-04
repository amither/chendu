import { test, expect } from 'vitest'
import { RARITY, RARITY_DIRS, DEFAULT_SERIES, parseManifest, loadDeck, drawFrom, pickCard, recordDraw, groupBySeries, migrateCollected } from '../src/lib/cards.js'

// A deck is whatever the resource pack contains; the code knows no card names.
const manifest = {
  version: 1,
  cards: [
    { id: '西游记/legendary/孙悟空', name: '孙悟空', rarity: 'legendary', series: '西游记', img: 'cards/西游记/legendary/孙悟空.jpg' },
    { id: '西游记/rare/唐僧', name: '唐僧', rarity: 'rare', series: '西游记', img: 'cards/西游记/rare/唐僧.jpg' },
    { id: '西游记/common/哪吒', name: '哪吒', rarity: 'common', series: '西游记', img: 'cards/西游记/common/哪吒.jpg' },
    { id: '西游记/common/土地公', name: '土地公', rarity: 'common', series: '西游记', img: 'cards/西游记/common/土地公.jpg' },
    { id: '昆虫/legendary/兰花螳螂', name: '兰花螳螂', rarity: 'legendary', series: '昆虫', fact: '长得像一朵花，躲在花丛里等小虫飞过来。', img: 'cards/昆虫/legendary/兰花螳螂.jpg' },
    { id: '昆虫/common/蜜蜂', name: '蜜蜂', rarity: 'common', series: '昆虫', fact: '跳八字舞告诉同伴花在哪里。', img: 'cards/昆虫/common/蜜蜂.jpg' },
  ],
}
const deck = parseManifest(manifest)
const seq = (...v) => ((i) => () => v[Math.min(i++, v.length - 1)])(0)

test('the three rarities map to the folder names of the resource pack', () => {
  expect(Object.keys(RARITY).sort()).toEqual(['common', 'legendary', 'rare'])
  expect(RARITY_DIRS).toEqual({ 传说: 'legendary', 稀有: 'rare', 普通: 'common' })
})

test('parseManifest keeps only usable entries and never invents names', () => {
  expect(deck).toHaveLength(6)
  expect(deck[0]).toEqual({
    id: '西游记/legendary/孙悟空', name: '孙悟空', rarity: 'legendary', series: '西游记',
    img: 'cards/西游记/legendary/孙悟空.jpg', fact: '',
  })
  const messy = parseManifest({
    cards: [
      { id: 'a', name: 'A', rarity: 'common', series: '甲', img: 'cards/common/a.jpg' },
      { id: 'b', name: 'B', rarity: 'mythic', series: '甲', img: 'x.jpg' }, // unknown rarity
      { id: 'c', rarity: 'rare', series: '甲', img: 'x.jpg' }, // no name
      { id: 'a', name: 'dup', rarity: 'rare', series: '甲', img: 'y.jpg' }, // duplicate id
      { id: 'd', name: 'D', rarity: 'common', series: '乙', img: 'x.jpg', fact: '   ' }, // blank fact
      'nonsense',
    ],
  })
  expect(messy.map((c) => c.id)).toEqual(['a', 'd'])
  expect(messy[1].fact).toBe('')
  expect(parseManifest(null)).toEqual([])
  expect(parseManifest({ cards: 'x' })).toEqual([])
})

test('a pack from before series existed still draws and shows', () => {
  const old = parseManifest({ cards: [{ id: 'rare/唐僧', name: '唐僧', rarity: 'rare', img: 'cards/rare/唐僧.jpg' }] })
  expect(old[0].series).toBe(DEFAULT_SERIES)
  expect(old[0].fact).toBe('')
})

test('loadDeck reads the pack manifest, and an empty deck when there is none', async () => {
  let asked
  const ok = async (url) => {
    asked = url
    return { ok: true, json: async () => manifest }
  }
  expect(await loadDeck(ok)).toHaveLength(6)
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

test('the series a card is from never enters the roll: both can be drawn', () => {
  const common = deck.filter((c) => c.rarity === 'common')
  const names = [0, 0.34, 0.67, 0.999].map((r) => pickCard(common, 'common', () => r).name)
  expect(new Set(names)).toEqual(new Set(['哪吒', '土地公', '蜜蜂']))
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
  expect(pickCard(deck, 'common', () => 0.999).name).toBe('蜜蜂')
  expect(pickCard(deck, 'legendary', () => 0.5).name).toBe('兰花螳螂')
  expect(pickCard(deck, 'rare', () => 0).name).toBe('唐僧')
})

test('groupBySeries keeps the pack order, splits by rarity, counts what is collected', () => {
  const series = groupBySeries(deck, { '西游记/common/哪吒': { count: 2 }, '昆虫/legendary/兰花螳螂': { count: 1 } })
  expect(series.map((s) => [s.series, s.have, s.total])).toEqual([['西游记', 1, 4], ['昆虫', 1, 2]])
  expect(series[0].groups.map((g) => [g.rarity, g.cards.length, g.have])).toEqual([
    ['legendary', 1, 0], ['rare', 1, 0], ['common', 2, 1],
  ])
  // 昆虫 has no rare card in this pack, so no empty section for it.
  expect(series[1].groups.map((g) => g.rarity)).toEqual(['legendary', 'common'])
})

test('groupBySeries on an empty deck lists nothing', () => {
  expect(groupBySeries([], {})).toEqual([])
})

test('recordDraw counts duplicates and keeps the first date', () => {
  expect(recordDraw({}, 'a', '2026-12-04')).toEqual({ a: { count: 1, first: '2026-12-04' } })
  expect(recordDraw({ a: { count: 1, first: '2026-12-01' } }, 'a', '2026-12-04').a)
    .toEqual({ count: 2, first: '2026-12-01' })
})

test('a collection saved before series existed keeps its cards', () => {
  // The old pack keyed a card as `<rarity>/<name>`; it now carries the series.
  const old = { 'legendary/孙悟空': { count: 2, first: '2026-11-01' }, 'common/蜜蜂': { count: 1, first: '2026-11-08' } }
  const { collection, renamed } = migrateCollected(old, deck)
  expect(collection).toEqual({
    '西游记/legendary/孙悟空': { count: 2, first: '2026-11-01' },
    '昆虫/common/蜜蜂': { count: 1, first: '2026-11-08' },
  })
  expect(renamed.map((r) => [r.from, r.to])).toEqual([
    ['legendary/孙悟空', '西游记/legendary/孙悟空'],
    ['common/蜜蜂', '昆虫/common/蜜蜂'],
  ])
})

test('an id that already fits the pack is left exactly as it is', () => {
  const now = { '昆虫/common/蜜蜂': { count: 3, first: '2026-11-08' } }
  const { collection, renamed } = migrateCollected(now, deck)
  expect(collection).toEqual(now)
  expect(renamed).toEqual([])
})

test('an old id matching more than one card, or none, is not guessed at', () => {
  const twin = parseManifest({ cards: [
    { id: '甲/common/蜜蜂', name: '蜜蜂', rarity: 'common', series: '甲', img: 'a.jpg' },
    { id: '乙/common/蜜蜂', name: '蜜蜂', rarity: 'common', series: '乙', img: 'b.jpg' },
  ] })
  const old = { 'common/蜜蜂': { count: 1, first: '2026-11-08' }, 'common/蜘蛛': { count: 1, first: '2026-11-09' } }
  const { collection, renamed } = migrateCollected(old, twin)
  expect(collection).toEqual(old) // ambiguous, and unmatched: both left for the art to return
  expect(renamed).toEqual([])
})

test('the rest of the collection is untouched', () => {
  const { collection } = migrateCollected({ 'common/哪吒': { count: 4, first: '2026-10-30' } }, deck)
  expect(collection).toEqual({ '西游记/common/哪吒': { count: 4, first: '2026-10-30' } })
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
