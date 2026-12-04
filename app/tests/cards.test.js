import { test, expect } from 'vitest'
import { DECK, RARITY, drawFrom, pickCard, recordDraw } from '../src/lib/cards.js'

test('the deck has 24 distinct characters with everything a card shows', () => {
  expect(DECK).toHaveLength(24)
  expect(new Set(DECK.map((c) => c.id)).size).toBe(24)
  for (const c of DECK) {
    expect(c, c.id).toMatchObject({ name: expect.any(String), title: expect.any(String), treasure: expect.any(String), emoji: expect.any(String) })
    expect(Object.keys(RARITY)).toContain(c.rarity)
  }
  const count = (r) => DECK.filter((c) => c.rarity === r).length
  expect([count('legendary'), count('rare'), count('common')]).toEqual([4, 8, 12])
})

test('the characters the user picked are in the deck', () => {
  for (const name of ['孙悟空', '观音菩萨', '如来佛祖', '玉皇大帝', '太上老君', '王母娘娘', '托塔李天王', '嫦娥', '玉兔', '白骨精', '红孩儿'])
    expect(DECK.some((c) => c.name === name), name).toBe(true)
  for (const name of ['山神', '小妖', '巡山小校', '九头虫', '黄袍怪', '赛太岁', '黄风怪'])
    expect(DECK.some((c) => c.name === name), name).toBe(false)
})

// rand() feeds the rolls in order: first whether anything drops, then rarity.
const seq = (...values) => (i => () => values[Math.min(i++, values.length - 1)])(0)

test('the odds: mostly nothing, then common, rare, legendary', () => {
  expect(drawFrom(seq(0.2))).toBeNull() // 0.2 is not under the 0.2 chance
  expect(drawFrom(seq(0.99))).toBeNull()
  expect(drawFrom(seq(0.199, 0.0)).rarity).toBe('common')
  expect(drawFrom(seq(0.199, 0.849)).rarity).toBe('common')
  expect(drawFrom(seq(0.199, 0.85)).rarity).toBe('rare')
  expect(drawFrom(seq(0.199, 0.979)).rarity).toBe('rare')
  expect(drawFrom(seq(0.199, 0.98)).rarity).toBe('legendary')
  expect(drawFrom(seq(0.199, 0.9999)).rarity).toBe('legendary')
})

test('finishing a day draws more often', () => {
  expect(drawFrom(seq(0.3), { chance: 'read' })).toBeNull() // 0.3 is over 0.2
  expect(drawFrom(seq(0.3, 0), { chance: 'day' })?.id).toBeTruthy() // under 0.6
})

test('pickCard draws within the rarity from the deck', () => {
  for (const rarity of Object.keys(RARITY)) {
    for (let i = 0; i < 50; i++) {
      const c = pickCard(rarity)
      expect(c.rarity).toBe(rarity)
      expect(DECK).toContain(c)
    }
  }
  expect(pickCard('rare', () => 0)).toBe(DECK.filter((c) => c.rarity === 'rare')[0])
  expect(pickCard('rare', () => 0.999)).toBe(DECK.filter((c) => c.rarity === 'rare').at(-1))
})

test('recordDraw counts duplicates and keeps the first date', () => {
  expect(recordDraw({}, 'wukong', '2026-12-04')).toEqual({ wukong: { count: 1, first: '2026-12-04' } })
  const twice = recordDraw({ wukong: { count: 1, first: '2026-12-01' } }, 'wukong', '2026-12-04')
  expect(twice.wukong).toEqual({ count: 2, first: '2026-12-01' })
})
