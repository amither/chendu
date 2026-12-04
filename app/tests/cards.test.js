import { test, expect } from 'vitest'
import { DECK, RARITY, drawFrom, pickCard, recordDraw } from '../src/lib/cards.js'

test('the deck has 39 distinct characters with everything a card shows', () => {
  expect(DECK).toHaveLength(39)
  expect(new Set(DECK.map((c) => c.id)).size).toBe(39)
  for (const c of DECK) {
    expect(c, c.id).toMatchObject({ name: expect.any(String), title: expect.any(String), treasure: expect.any(String), emoji: expect.any(String) })
    expect(Object.keys(RARITY)).toContain(c.rarity)
  }
  const count = (r) => DECK.filter((c) => c.rarity === r).length
  expect([count('legendary'), count('rare'), count('common')]).toEqual([4, 8, 27])
})

test('every character in the supplied card art is in the deck', () => {
  for (const name of ['孙悟空', '观音菩萨', '如来佛祖', '玉皇大帝', '猪八戒', '沙僧', '唐僧', '白龙马', '牛魔王', '红孩儿', '白骨精', '二郎神',
    '哪吒', '铁扇公主', '金角大王', '银角大王', '蜘蛛精', '东海龙王', '太白金星', '太上老君', '王母娘娘', '托塔李天王', '嫦娥',
    '六耳猕猴', '黄风怪', '黄眉怪', '黑熊精', '菩提祖师', '镇元大仙', '弥勒佛', '文殊菩萨', '普贤菩萨', '地藏王菩萨', '土地公',
    '白象精', '青狮精', '金翅大鹏雕', '蝎子精', '虎力大仙'])
    expect(DECK.some((c) => c.name === name), name).toBe(true)
  for (const name of ['山神', '小妖', '巡山小校', '九头虫', '黄袍怪', '赛太岁', '玉兔'])
    expect(DECK.some((c) => c.name === name), name).toBe(false)
})

// rand() feeds the rolls in order: first whether anything drops, then rarity.
const seq = (...values) => (i => () => values[Math.min(i++, values.length - 1)])(0)

test('odds: common 50%, rare 30%, legendary 20%', () => {
  expect(drawFrom(seq(0.0)).rarity).toBe('common')
  expect(drawFrom(seq(0.499)).rarity).toBe('common')
  expect(drawFrom(seq(0.5)).rarity).toBe('rare')
  expect(drawFrom(seq(0.799)).rarity).toBe('rare')
  expect(drawFrom(seq(0.8)).rarity).toBe('legendary')
  expect(drawFrom(seq(0.9999)).rarity).toBe('legendary')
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
