import { test, expect } from 'vitest'
import { tokensFor } from '../src/lib/scoring.js'
import { heardTokens, alignTokens } from '../src/lib/align.js'

// 咏鹅: 18 body characters, indices 0-7 first line, 8-12 "白毛浮绿水", 13-17 "红掌拨清波".
const yonge = { subject: 'cn', title: '咏鹅', author: '骆宾王', dynasty: '唐代',
  lines: [{ text: '鹅鹅鹅，曲项向天歌。' }, { text: '白毛浮绿水，红掌拨清波。' }] }
const refCn = tokensFor(yonge)
const idx = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)

const align = (piece, ref, heard) => {
  const r = alignTokens(ref, heardTokens(piece.subject, heard), piece.subject)
  return { wrong: r.wrong.map((w) => w.i), missed: r.missed, extra: r.extra, subs: r.wrong }
}

test('heardTokens (cn): han characters and digits with toneless pinyin, rest ignored', () => {
  expect(heardTokens('cn', '《咏鹅》。唐，12 ab').map((t) => [t.text, t.py])).toEqual([
    ['咏', 'yong'], ['鹅', 'e'], ['唐', 'tang'], ['1', 'yi'], ['2', 'er'],
  ])
})

test('heardTokens (en): words, lower-cased without apostrophes', () => {
  expect(heardTokens('en', "It’s a Dog's day, 4 you!").map((t) => t.text)).toEqual(['its', 'a', 'dogs', 'day', '4', 'you'])
})

test('a perfect reading, header included, has no errors', () => {
  expect(align(yonge, refCn, '《咏鹅》。唐，骆宾王。鹅，鹅，鹅，曲项向天歌。白毛浮绿水，红掌拨清波。'))
    .toMatchObject({ wrong: [], missed: [], extra: 0 })
})

test('homophones recognized as other characters are not errors', () => {
  // 歌→哥 and 清→轻 sound the same
  expect(align(yonge, refCn, '鹅鹅鹅曲项向天哥白毛浮绿水红掌拨轻波'))
    .toMatchObject({ wrong: [], missed: [], extra: 0 })
})

test('a skipped line is reported as missed, even next to a homophone', () => {
  expect(align(yonge, refCn, '咏鹅，骆宾王。鹅鹅鹅，曲项向天哥。红掌拨清波。'))
    .toMatchObject({ wrong: [], missed: idx(8, 12), extra: 0 })
})

test('different sounds are misread characters', () => {
  const r = align(yonge, refCn, '鹅鹅鹅曲头向天歌白毛飘绿水红掌拨清波')
  expect(r).toMatchObject({ wrong: [4, 10], missed: [], extra: 0 })
  // each entry points at the heard token that stood in for the reference one
  expect(r.subs.map((s) => [s.i, s.heard])).toEqual([[4, 4], [10, 10]])
})

test('only the first line read: the rest is missed', () => {
  expect(align(yonge, refCn, '咏鹅，骆宾王。鹅鹅鹅，曲项向天歌。'))
    .toMatchObject({ wrong: [], missed: idx(8, 17), extra: 0 })
})

test('an extra character inside the reading counts as extra', () => {
  expect(align(yonge, refCn, '鹅鹅鹅曲项向天歌白毛毛浮绿水红掌拨清波'))
    .toMatchObject({ wrong: [], missed: [], extra: 1 })
})

test('extra characters before the first or after the last unit are not counted', () => {
  expect(align(yonge, refCn, '鹅鹅鹅鹅曲项向天歌白毛浮绿水红掌拨清波波'))
    .toMatchObject({ wrong: [], missed: [], extra: 0 })
})

test('noise before and after the reading is free', () => {
  expect(align(yonge, refCn, '好的，我开始了。鹅鹅鹅曲项向天歌白毛浮绿水红掌拨清波。谢谢老师。'))
    .toMatchObject({ wrong: [], missed: [], extra: 0 })
})

test('the title repeated inside the poem does not confuse the start', () => {
  // 咏鹅 contains 鹅 three times at the start of the body
  expect(align(yonge, refCn, '咏鹅。鹅鹅鹅曲项向天歌白毛浮绿水红掌拨清波'))
    .toMatchObject({ wrong: [], missed: [], extra: 0 })
})

test('digits are compared by their reading', () => {
  const piece = { subject: 'cn', title: '数', lines: [{ text: '一二三四五' }] }
  expect(align(piece, tokensFor(piece), '12345')).toMatchObject({ wrong: [], missed: [], extra: 0 })
})

const en = { subject: 'en', title: 'Apple', lines: [{ text: "Apple round, apple red,\nApple juicy, it's sweet." }] }
const refEn = tokensFor(en)

test('english: case, punctuation, apostrophes and the title do not matter', () => {
  expect(align(en, refEn, 'Apple. apple round, APPLE red, apple juicy, its sweet'))
    .toMatchObject({ wrong: [], missed: [], extra: 0 })
})

test('english: a different word is wrong, a skipped tail is missed', () => {
  // ref: 0 Apple 1 round 2 apple 3 red 4 Apple 5 juicy 6 it's 7 sweet
  expect(align(en, refEn, 'Apple round apple bread Apple juicy'))
    .toMatchObject({ wrong: [3], missed: [6, 7], extra: 0 })
})

test('long pieces with a skipped sentence and one misread word', () => {
  const words = Array.from({ length: 120 }, (_, i) => `w${i}`)
  const piece = { subject: 'en', title: 'Long', lines: [{ text: words.join(' ') + '.' }] }
  const ref = tokensFor(piece)
  const heard = words.filter((_, i) => i < 40 || i > 54).map((w, k) => (k === 5 ? 'zzz' : w)).join(' ')
  expect(align(piece, ref, heard)).toMatchObject({ wrong: [5], missed: idx(40, 54), extra: 0 })
})

test('large pieces align quickly', () => {
  const text = Array.from({ length: 330 }, (_, i) => '天地玄黄宇宙洪荒日月盈昃辰宿列张'[i % 16]).join('')
  const piece = { subject: 'cn', title: '长', lines: [{ text }] }
  const ref = tokensFor(piece)
  const t = Date.now()
  const r = align(piece, ref, text.slice(0, 100) + text.slice(120))
  expect(Date.now() - t).toBeLessThan(500)
  expect(r.missed).toHaveLength(20)
})

test('an identical character is preferred over a homophone when both fit', () => {
  // 项 (xiang) and 向 (xiang) sound the same; the heard 项 belongs to the 项 in the text.
  const ref = tokensFor({ subject: 'cn', title: 't', lines: [{ text: '鹅鹅鹅曲项向天歌' }] })
  expect(align({ subject: 'cn' }, ref, '鹅鹅鹅曲项'))
    .toMatchObject({ wrong: [], missed: [5, 6, 7], extra: 0 })
  expect(align({ subject: 'cn' }, ref, '曲项向'))
    .toMatchObject({ wrong: [], missed: [0, 1, 2, 6, 7], extra: 0 })
})
