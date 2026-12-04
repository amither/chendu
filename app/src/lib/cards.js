// 西游记人物卡：读完一遍随机掉落。id 也是插图文件名（public/cards/<id>.png），
// 图片没放进来时用 emoji 占位。
export const RARITY = {
  common: { label: '普通', stars: 1, emoji: '🪙' },
  rare: { label: '稀有', stars: 2, emoji: '💎' },
  legendary: { label: '传说', stars: 3, emoji: '👑' },
}

export const DECK = [
  // 传说
  { id: 'sunwukong', name: '孙悟空', title: '齐天大圣', treasure: '如意金箍棒', emoji: '🐒', rarity: 'legendary' },
  { id: 'guanyinpusa', name: '观音菩萨', title: '南海救苦', treasure: '净瓶杨柳', emoji: '🌸', rarity: 'legendary' },
  { id: 'rulaifozu', name: '如来佛祖', title: '西天佛祖', treasure: '掌心佛国', emoji: '🪷', rarity: 'legendary' },
  { id: 'yuhuangdadi', name: '玉皇大帝', title: '天庭之主', treasure: '九龙玉玺', emoji: '👑', rarity: 'legendary' },
  // 稀有
  { id: 'zhubajie', name: '猪八戒', title: '天蓬元帅', treasure: '九齿钉耙', emoji: '🐷', rarity: 'rare' },
  { id: 'shaseng', name: '沙僧', title: '卷帘大将', treasure: '降妖宝杖', emoji: '🧔', rarity: 'rare' },
  { id: 'tangseng', name: '唐僧', title: '金蝉子', treasure: '九环锡杖', emoji: '🧘', rarity: 'rare' },
  { id: 'bailongma', name: '白龙马', title: '西海三太子', treasure: '龙珠', emoji: '🐴', rarity: 'rare' },
  { id: 'niumowang', name: '牛魔王', title: '平天大圣', treasure: '混铁棍', emoji: '🐂', rarity: 'rare' },
  { id: 'honghaier', name: '红孩儿', title: '圣婴大王', treasure: '三昧真火', emoji: '🔥', rarity: 'rare' },
  { id: 'baigujing', name: '白骨精', title: '白骨夫人', treasure: '解尸法', emoji: '💀', rarity: 'rare' },
  { id: 'erlangshen', name: '二郎神', title: '二郎显圣', treasure: '三尖两刃刀', emoji: '🐕', rarity: 'rare' },
  // 普通
  { id: 'nezha', name: '哪吒', title: '三坛海会', treasure: '乾坤圈·混天绫', emoji: '🌀', rarity: 'common' },
  { id: 'tieshangongzhu', name: '铁扇公主', title: '罗刹女', treasure: '芭蕉扇', emoji: '🍃', rarity: 'common' },
  { id: 'jinjiaodawang', name: '金角大王', title: '平顶山妖王', treasure: '紫金红葫芦', emoji: '🍶', rarity: 'common' },
  { id: 'yinjiaodawang', name: '银角大王', title: '平顶山妖王', treasure: '羊脂玉净瓶', emoji: '🏺', rarity: 'common' },
  { id: 'zhizhujing', name: '蜘蛛精', title: '盘丝洞主', treasure: '蛛丝', emoji: '🕷️', rarity: 'common' },
  { id: 'donghailongwang', name: '东海龙王', title: '四海之首', treasure: '定海神针', emoji: '🐉', rarity: 'common' },
  { id: 'taibaijinxing', name: '太白金星', title: '天庭信使', treasure: '拂尘', emoji: '🌟', rarity: 'common' },
  { id: 'taishanglaojun', name: '太上老君', title: '兜率宫主', treasure: '金刚琢', emoji: '⚗️', rarity: 'common' },
  { id: 'wangmuniangniang', name: '王母娘娘', title: '瑶池金母', treasure: '蟠桃', emoji: '🍑', rarity: 'common' },
  { id: 'tuotalitianwang', name: '托塔李天王', title: '天庭元帅', treasure: '玲珑宝塔', emoji: '🗼', rarity: 'common' },
  { id: 'change', name: '嫦娥', title: '月宫仙子', treasure: '广寒宫', emoji: '🌙', rarity: 'common' },
  { id: 'liuermihou', name: '六耳猕猴', title: '假美猴王', treasure: '随心铁杆兵', emoji: '🙈', rarity: 'common' },
  { id: 'huangfengguai', name: '黄风怪', title: '黄风洞主', treasure: '三昧神风', emoji: '🌪️', rarity: 'common' },
  { id: 'huangmeiguai', name: '黄眉怪', title: '小雷音寺主', treasure: '金铙', emoji: '🔔', rarity: 'common' },
  { id: 'heixiongjing', name: '黑熊精', title: '黑风山妖王', treasure: '黑缨枪', emoji: '🐻', rarity: 'common' },
  { id: 'putizushi', name: '菩提祖师', title: '斜月三星洞主', treasure: '七十二变', emoji: '🧙', rarity: 'common' },
  { id: 'zhenyuandaxian', name: '镇元大仙', title: '地仙之祖', treasure: '人参果', emoji: '🍒', rarity: 'common' },
  { id: 'milefo', name: '弥勒佛', title: '东来佛祖', treasure: '人种袋', emoji: '😄', rarity: 'common' },
  { id: 'wenshupusa', name: '文殊菩萨', title: '五台山之主', treasure: '青狮坐骑', emoji: '🦁', rarity: 'common' },
  { id: 'puxianpusa', name: '普贤菩萨', title: '峨眉山之主', treasure: '白象坐骑', emoji: '🐘', rarity: 'common' },
  { id: 'dicangwangpusa', name: '地藏王菩萨', title: '幽冥教主', treasure: '谛听', emoji: '🔮', rarity: 'common' },
  { id: 'tudigong', name: '土地公', title: '一方土地', treasure: '拐杖', emoji: '🪵', rarity: 'common' },
  { id: 'baixiangjing', name: '白象精', title: '狮驼岭三魔', treasure: '长鼻卷', emoji: '🐘', rarity: 'common' },
  { id: 'qingshijing', name: '青狮精', title: '狮驼岭大魔', treasure: '吞天大嘴', emoji: '🦁', rarity: 'common' },
  { id: 'jinchidapengdiao', name: '金翅大鹏雕', title: '狮驼岭三魔', treasure: '阴阳二气瓶', emoji: '🦅', rarity: 'common' },
  { id: 'xiezijing', name: '蝎子精', title: '琵琶洞主', treasure: '倒马毒桩', emoji: '🦂', rarity: 'common' },
  { id: 'hulidaxian', name: '虎力大仙', title: '车迟国国师', treasure: '呼风唤雨', emoji: '🐯', rarity: 'common' },
]

// A card drops every time a day's reading is finished (exactly one a day):
// common 50%, rare 30%, legendary 20%.
const RARITY_ODDS = [[0.5, 'common'], [0.8, 'rare'], [1, 'legendary']]

export function drawFrom(rand = Math.random) {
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
