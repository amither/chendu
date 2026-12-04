// 西游记人物卡：读完一遍随机掉落。id 也是插图文件名（public/cards/<id>.png），
// 图片没放进来时用 emoji 占位。
export const RARITY = {
  common: { label: '普通', stars: 1, emoji: '🪙' },
  rare: { label: '稀有', stars: 2, emoji: '💎' },
  legendary: { label: '传说', stars: 3, emoji: '👑' },
}

export const DECK = [
  // 传说
  { id: 'wukong', name: '孙悟空', title: '齐天大圣', treasure: '如意金箍棒', emoji: '🐒', rarity: 'legendary' },
  { id: 'guanyin', name: '观音菩萨', title: '南海救苦', treasure: '净瓶杨柳', emoji: '🌸', rarity: 'legendary' },
  { id: 'rulai', name: '如来佛祖', title: '西天佛祖', treasure: '掌心佛国', emoji: '🪷', rarity: 'legendary' },
  { id: 'yudi', name: '玉皇大帝', title: '天庭之主', treasure: '九龙玉玺', emoji: '👑', rarity: 'legendary' },
  // 稀有
  { id: 'bajie', name: '猪八戒', title: '天蓬元帅', treasure: '九齿钉耙', emoji: '🐷', rarity: 'rare' },
  { id: 'shaseng', name: '沙僧', title: '卷帘大将', treasure: '降妖宝杖', emoji: '🧔', rarity: 'rare' },
  { id: 'tangseng', name: '唐僧', title: '金蝉子', treasure: '九环锡杖', emoji: '🧘', rarity: 'rare' },
  { id: 'bailongma', name: '白龙马', title: '西海三太子', treasure: '龙珠', emoji: '🐴', rarity: 'rare' },
  { id: 'niumowang', name: '牛魔王', title: '平天大圣', treasure: '混铁棍', emoji: '🐂', rarity: 'rare' },
  { id: 'honghaier', name: '红孩儿', title: '圣婴大王', treasure: '三昧真火', emoji: '🔥', rarity: 'rare' },
  { id: 'baigujing', name: '白骨精', title: '白骨夫人', treasure: '解尸法', emoji: '💀', rarity: 'rare' },
  { id: 'erlangshen', name: '二郎神', title: '二郎显圣', treasure: '三尖两刃刀', emoji: '🐕', rarity: 'rare' },
  // 普通
  { id: 'nezha', name: '哪吒', title: '三坛海会', treasure: '乾坤圈·混天绫', emoji: '🌀', rarity: 'common' },
  { id: 'tieshan', name: '铁扇公主', title: '罗刹女', treasure: '芭蕉扇', emoji: '🍃', rarity: 'common' },
  { id: 'jiaoyin', name: '金角大王', title: '平顶山妖王', treasure: '紫金红葫芦', emoji: '🍶', rarity: 'common' },
  { id: 'yinjiao', name: '银角大王', title: '平顶山妖王', treasure: '羊脂玉净瓶', emoji: '🏺', rarity: 'common' },
  { id: 'zhizhu', name: '蜘蛛精', title: '盘丝洞主', treasure: '蛛丝', emoji: '🕷️', rarity: 'common' },
  { id: 'longwang', name: '东海龙王', title: '四海之首', treasure: '定海神针', emoji: '🐉', rarity: 'common' },
  { id: 'taibai', name: '太白金星', title: '天庭信使', treasure: '拂尘', emoji: '🌟', rarity: 'common' },
  { id: 'laojun', name: '太上老君', title: '兜率宫主', treasure: '金刚琢', emoji: '⚗️', rarity: 'common' },
  { id: 'wangmu', name: '王母娘娘', title: '瑶池金母', treasure: '蟠桃', emoji: '🍑', rarity: 'common' },
  { id: 'litianwang', name: '托塔李天王', title: '天庭元帅', treasure: '玲珑宝塔', emoji: '🗼', rarity: 'common' },
  { id: 'change', name: '嫦娥', title: '月宫仙子', treasure: '玉兔', emoji: '🌙', rarity: 'common' },
  { id: 'yutu', name: '玉兔', title: '月宫捣药', treasure: '玉杵', emoji: '🐰', rarity: 'common' },
]

// What one "读完一遍" can produce. All random: mostly nothing at all.
export const CHANCE = { read: 0.2, day: 0.6 }
// Once something drops, which rarity (common | rare | legendary).
const RARITY_ODDS = [[0.85, 'common'], [0.98, 'rare'], [1, 'legendary']]

export function drawFrom(rand = Math.random, { chance = 'read' } = {}) {
  const roll = rand()
  if (roll >= CHANCE[chance]) return null
  // Use the same roll to pick the rarity, so one random number per draw.
  const r = rand()
  const rarity = RARITY_ODDS.find(([upTo]) => r < upTo)[1]
  return pickCard(rarity, rand)
}

export function pickCard(rarity, rand = Math.random) {
  const pool = DECK.filter((c) => c.rarity === rarity)
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))]
}

// Collection: { [cardId]: { count, first } } — duplicates are counted.
export function recordDraw(collected, id, date) {
  const had = collected[id]
  return { ...collected, [id]: { count: (had?.count ?? 0) + 1, first: had?.first ?? date } }
}
