// 卡片资源包：代码不认识任何卡片，卡牌完全由 public/cards/manifest.json 决定。
// 资源包由 scripts/build_cards.py 从每个系列（西游记、昆虫……）的
// 「传说 / 稀有 / 普通」三个目录生成，往目录里加图片、重新生成资源包就多一张卡。
export const RARITY = {
  legendary: { label: '传说', emoji: '👑', order: 0, stars: 3 },
  rare: { label: '稀有', emoji: '💎', order: 1, stars: 2 },
  common: { label: '普通', emoji: '🪙', order: 2, stars: 1 },
}

// Folder name in the resource pack → rarity key.
export const RARITY_DIRS = { 传说: 'legendary', 稀有: 'rare', 普通: 'common' }

export const MANIFEST_URL = './cards/manifest.json'

// The series a card belongs to; a pack built before series existed reads as one.
export const DEFAULT_SERIES = '卡片'

// Entries the app can't draw or show are dropped, so a half-written pack
// still works for everything else in it.
export function parseManifest(manifest) {
  const seen = new Set()
  const cards = Array.isArray(manifest?.cards) ? manifest.cards : []
  return cards.filter((c) => {
    const ok = c && typeof c.id === 'string' && typeof c.name === 'string'
      && typeof c.img === 'string' && RARITY[c.rarity] && !seen.has(c.id)
    if (ok) seen.add(c.id)
    return ok
  }).map(({ id, name, rarity, img, series, fact }) => ({
    id, name, rarity, img,
    series: typeof series === 'string' && series.trim() ? series.trim() : DEFAULT_SERIES,
    fact: typeof fact === 'string' ? fact.trim() : '',
  }))
}

export async function loadDeck(fetchImpl = globalThis.fetch) {
  try {
    const res = await fetchImpl(MANIFEST_URL, { cache: 'no-cache' })
    return res?.ok ? parseManifest(await res.json()) : []
  } catch {
    return [] // no pack yet, or offline before the first load
  }
}

// One card is drawn each time a day's reading is finished:
// common 50%, rare 30%, legendary 20%. The series a card comes from is not
// part of the roll — any card in the pack can turn up.
const RARITY_ODDS = [[0.5, 'common'], [0.8, 'rare'], [1, 'legendary']]
// If the pack has no card of the rolled rarity, try these in turn.
const FALLBACK = { common: ['rare', 'legendary'], rare: ['common', 'legendary'], legendary: ['rare', 'common'] }

export function drawFrom(deck, rand = Math.random) {
  const rolled = RARITY_ODDS.find(([upTo]) => rand() < upTo)[1]
  for (const rarity of [rolled, ...FALLBACK[rolled]]) {
    const card = pickCard(deck, rarity, rand)
    if (card) return card
  }
  return null // empty pack
}

export function pickCard(deck, rarity, rand = Math.random) {
  const pool = deck.filter((c) => c.rarity === rarity)
  return pool.length ? pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))] : null
}

// Series in the order the pack lists them, each split by rarity.
export function groupBySeries(deck, collected = {}) {
  const series = [...new Set(deck.map((c) => c.series))]
  return series.map((name) => {
    const cards = deck.filter((c) => c.series === name)
    const groups = Object.keys(RARITY)
      .sort((a, b) => RARITY[a].order - RARITY[b].order)
      .map((rarity) => {
        const ofRarity = cards.filter((c) => c.rarity === rarity)
        return {
          rarity, label: RARITY[rarity].label, cards: ofRarity,
          have: ofRarity.filter((c) => collected[c.id]).length,
        }
      })
      .filter((g) => g.cards.length) // a series may have no card of some rarity
    return {
      series: name, groups,
      have: cards.filter((c) => collected[c.id]).length,
      total: cards.length,
    }
  })
}

// Collection: { [cardId]: { count, first } } — duplicates are counted.
export function recordDraw(collected, id, date) {
  const had = collected[id]
  return { ...collected, [id]: { count: (had?.count ?? 0) + 1, first: had?.first ?? date } }
}

// Packs built before series existed keyed a card as `<rarity>/<name>`. The id
// is what a collection remembers, so carry an old entry over to the one card
// in the new pack it can only be; anything still unmatched is left alone, in
// case its art comes back.
export function migrateCollected(collected, deck) {
  const known = new Set(deck.map((c) => c.id))
  const collection = {}
  const renamed = []
  for (const [id, entry] of Object.entries(collected)) {
    if (known.has(id)) {
      collection[id] = entry
      continue
    }
    const candidates = deck.filter((c) => c.id.endsWith(`/${id}`))
    if (candidates.length === 1) {
      collection[candidates[0].id] = entry
      renamed.push({ from: id, to: candidates[0].id })
    } else {
      collection[id] = entry
    }
  }
  return { collection, renamed }
}

// Cards are earned by consistency: one guaranteed card each time a subject's
// streak reaches a multiple of everyDays (7 by default), never otherwise.
export function isCardDay(streak, everyDays) {
  const every = Math.floor(everyDays)
  return streak > 0 && every > 0 && streak % every === 0
}
