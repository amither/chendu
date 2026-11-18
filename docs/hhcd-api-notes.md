# 好好晨读 API 笔记（已实测）

来源：`hhcd_751810.apk`（uni-app `__UNI__345D003`），代码在 `assets/apps/__UNI__345D003/www/app-service.js`。

## 调用约定

- Base URL：`https://hhxdc.bangkao.com/xdcapi/`
- 全部 **POST + JSON 请求体**（form 编码或 GET 会返回 `500 系统异常`）
- 请求头：`token: <用户登录 token>`、`accessToken: fb4734a9e20a6e0b83a9d30c2a21cf5c6dad4320`
- 返回：`{code:200, msg, data, total}`
- 音频、图片在腾讯 COS（`xdimgs.xd6.cn`），无需鉴权，可直接下载

## 语文 337

| 接口 | 请求体 | 返回要点 |
|---|---|---|
| `learn/morningReadLevel/list` | `{status:1}` | 等级：2=海淀名校晨读精选，5=初中语文337 |
| `learn/morningReadPlan/list` | `{levelId:2}` | 一到六年级上下册；一上 id=7，一下 id=31；每册 144 篇 |
| `learn/morningReadRecord/getWeekList` | `{grade_id}` | 16 周 |
| `learn/morningReadRecord/getWeekDetail` | `{grade_id, week}` | `weeks[].days[].records[]`：`poem_id, poem_title, content, author_name, dynasty, form_title(诗/童谣童诗/文言文…), total_times(本日读几遍)` —— 已排好 337 日程 |
| `xsc/poem/getPoemDetail` | `{poem_id}` | `content_detail`（逐字拼音 JSON：`c` 字、`p` 拼音、`t=1` 多音字）、`poem_title_detail`、`audio_url`（正文朗读 mp3）、`author_image`、`detail_list`（type 2 译文+音频，3 注释，4 赏析，5 背景，6 背诵技巧） |

## 英语 337

| 接口 | 请求体 | 返回要点 |
|---|---|---|
| `learn/xdcMorningReadRecord/getXdcMorningReadLevelList` | `{}` | 1=英语晨读 |
| `learn/xdcMorningReadRecord/getXdcMorningReadPlanList` | `{level_id:1}` | 1=初级(1-2年级)，2=中级，3=高级；各 56 篇 |
| `learn/xdcMorningReadRecord/getWeekList` | `{type:2, book_id}` | 周列表 |
| `learn/xdcMorningReadRecord/getWeekDetail` | `{type:2, book_id, week}` | 每天 1 篇：`situational_id, situational_title, title_translate, total_times` |
| `external/situationalProse/getInfo` | `{id:situational_id, book_id, unit_id:0, isAsc:"desc"}` | `title, cover, sentence_list[]`：`sentence_content`, `translate`, `audio`(mp3), `word_list[]`（音标/释义） |
