import { test, expect } from 'vitest'
import { lineText, lineChars, readLocked } from '../src/lib/piece.js'

test('lineText for curated, text and english lines', () => {
  expect(lineText({ chars: [{ c: '鹅', p: 'é' }, { c: '，', p: '' }] })).toBe('鹅，')
  expect(lineText({ text: 'Apple red.' })).toBe('Apple red.')
})

test('lineChars keeps curated pinyin', () => {
  const chars = [{ c: '曲', p: 'qū' }]
  expect(lineChars({ chars })).toBe(chars)
})

test('lineChars generates pinyin for text-only lines', () => {
  expect(lineChars({ text: '白毛浮绿水。' })).toEqual([
    { c: '白', p: 'bái' }, { c: '毛', p: 'máo' }, { c: '浮', p: 'fú' },
    { c: '绿', p: 'lǜ' }, { c: '水', p: 'shuǐ' }, { c: '。', p: '' },
  ])
})

test('readLocked: 读完一遍 needs a recording, unless recording is impossible', () => {
  expect(readLocked({ hasRecording: false, canRecord: true })).toBe(true)
  expect(readLocked({ hasRecording: true, canRecord: true })).toBe(false)
  // No microphone (unsupported or permission denied): never block the child.
  expect(readLocked({ hasRecording: false, canRecord: false })).toBe(false)
})
