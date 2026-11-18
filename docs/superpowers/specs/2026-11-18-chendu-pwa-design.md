# 337 晨读 PWA 设计

日期：2026-11-18
用户：一年级孩子，在家用 iPad；家长负责导入内容和设置。

## 目标

做一个仿照"好好晨读"的 337 晨读 PWA，只做语文晨读和英语晨读，自家使用，不收费。

337 晨读法：每周 9 篇（一年级多为 3 种体裁 × 3 篇），7 天一个周期。每天复习旧篇读 1 遍、新篇读 2 遍，第 7 天串读全周。每天的篇目和遍数直接沿用抓取到的排课数据，App 不自己排。

## 范围

做：
- 语文、英语两条独立的进度
- 朗读页：范读和句子高亮、拼音开关、遍数计数、录音回放
- 打卡和星星
- 家长设置：导入内容包、选计划和起始位置、录音管理、打卡日历、进度备份
- 离线可用，可安装到 iPad 主屏幕

暂不做：英语点词释义、账号和云同步、多个孩子。

## 内容来源与边界

- 素材通过 `scripts/fetch.py` 从好好晨读后端抓取（限速，接口见 `docs/hhcd-api-notes.md`），存在 `data/`，不进入 git。
- 一年级（语文 grade 7、31，英语 book 1）抓了完整内容：精校拼音、译文注释、真人音频。
- 二到六年级语文只抓了排课表和原文，没有音频和详情。英语中高级没抓。
- **公开的 App 本体不包含任何好好晨读的内容。** 所有内容都以私有内容包的形式导入到 iPad 本机。

## 架构

```
chendu/
  app/                 Vue 3 + Vite + vite-plugin-pwa + Pinia
  scripts/fetch.py     抓取（已完成）
  scripts/build_pack.py  data/ → 内容包 zip
  data/                原始数据和音频（gitignore）
  dist-packs/          生成的 zip（gitignore）
```

部署：GitHub Actions 构建 `app/`，发布到 GitHub Pages。

### 内容包格式

```
manifest.json
  { "id": "g1", "version": 1, "title": "...", "plans": ["cn-7", ...] }
plans/{planId}.json
  { "id", "subject": "cn"|"en", "title",
    "weeks": [ { "week": 1, "days": [ { "day": 1,
       "items": [ { "pieceId", "times": 1|2 } ] } ] } ] }
pieces/{pieceId}.json
  { "id", "subject", "title", "titleTranslate"?, "author"?, "dynasty"?, "form"?,
    "lines": [ ... ],
    "audio"?: "audio/xxx.mp3",          // 语文整篇
    "translation"?: [string], "notes"?: [{title, content}] }
  语文 lines: [ { "chars": [ { "c": "鹅", "p": "é" } ] } ]   // 标点 p 为 ""
  英语 lines: [ { "text", "translate", "audio": "audio/xxx.mp3" } ]
audio/...
```

- `pieceId`：语文用 `cn-{poem_id}`，英语用 `en-{situational_id}`。
- 两个包：
  - `chendu-g1.zip`：计划 cn-7、cn-31、en-1，包含完整篇目和音频。
  - `chendu-text.zip`：计划 cn-8…cn-36（二到六年级），只有原文，没有 `chars` 拼音，没有音频。
- 文字包里的篇目 `lines` 只给 `{ "text" }`。App 显示时用 `pinyin-pro` 现场生成拼音。

### iPad 本机存储（IndexedDB，`idb`）

| store | key | 内容 |
|---|---|---|
| packs | id | manifest |
| plans | id | 计划 |
| pieces | id | 篇目 |
| audio | path | Blob |
| progress | subject | `{ planId, week, day, done: { [itemIndex]: count } }` |
| checkins | date (YYYY-MM-DD) | `{ cn: bool, en: bool, star: bool }` |
| recordings | 自增 | `{ date, subject, pieceId, round, blob, durationSec }` |
| settings | key | 拼音开关等 |

导入时调用 `navigator.storage.persist()` 申请持久化存储。

## 页面

1. **首页**：显示累计星星；语文、英语两张卡片，写明计划名、第几周第几天、今日已读和应读篇数，以及该科的连续天数。没有内容包时只显示导入引导。右上角齿轮长按 2 秒进入家长设置。
2. **今日清单**：按顺序列出当天篇目，标"复习"或"新学"（`times` 为 1 是复习，为 2 是新学），用遍数圆点显示进度。
3. **朗读页**（横屏优先，竖屏时按钮移到底部）：
   - 正文用大字，拼音以 ruby 排版，可以开关。
   - 按钮：听范读、录一遍、听我读的、读完一遍 ✓。
   - 读够遍数后自动跳下一篇；当天全部读完回首页，标记该科今日完成。
4. **打卡**：两科都读完的当天，弹出动画并得一颗星。
5. **家长设置**：导入内容包、选计划和调整周天、录音管理、打卡日历、进度备份（导出和导入 JSON，不含录音）。

## 关键行为

- **进度推进（按完成度，不看日期）**：当天所有条目读够遍数，就把 day 加 1；过了第 7 天进入下一周；整册读完时提示家长选下一个计划。漏读的日子自动顺延。
- **打卡**：以"自然日内该科的当天任务全部完成"为准，记在当天日期下。连续天数按科目分别统计：语文、英语各自从今天（今天未完成则从昨天）往前数该科完成的连续日期。星星仍只在两科当天都完成时得一颗。
- **高亮**：
  - 英语：按段播放各自的音频，正在播的那段高亮。
  - 语文：整篇只有一个音频，按每行字数（不计标点）比例估算各行起止时间，随 `timeupdate` 高亮。
  - 没有音频时用 `speechSynthesis` 逐行朗读，按行高亮。
- **录音**：`MediaRecorder`（iPad 上是 `audio/mp4`），录完存入 recordings。不和"读完一遍"绑定。麦克风被拒时按钮变灰，并给出提示。录音全部保留，在设置里手动清理（单条或按月删），显示总占用。
- **导入**：用 `fflate` 解压，先校验 manifest 和引用完整性，再在一个事务里写入；失败就整包回滚。重复导入同一个包会覆盖内容，不动 progress、checkins、recordings。

## 错误处理

- 没有内容包：首页显示引导。
- 音频缺失：改用 TTS（`zh-CN` / `en-US`）。
- 没拿到持久化存储：设置页提示有被系统清理的风险。
- 导入失败：显示具体原因，不留下半截数据。

## 测试

- Vitest 覆盖：进度推进（篇、天、周、册尾）、分科连续天数计算、高亮时间估算、内容包校验。
- pytest 覆盖 `build_pack.py`：包结构正确、引用的音频都存在、两个包互不重叠。
- iPad 实机验收清单：安装到主屏、离线打开、导入、朗读与高亮、录音和回放、打卡、横竖屏切换。
