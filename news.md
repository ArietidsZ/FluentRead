# News pages · Qwen4-35B-A3B

[PR #1643](https://github.com/FluentRead/FluentRead/pull/1643) · [45 page traces](bench/news.csv) · [96 individual headline requests](bench/headline-requests.csv)

**The main win was what appeared first.** On Ground News, the initial scan used to spend the first slots translating menus. With a brief discovery window for the article, the first headline appeared at 1.10 s. On Hacker News, short related links could share one call.

## 页面结果

Chrome 160 · 1440 × 900 · 同一台 RTX 5090 工作站 · 本机 PolyStrata 0.1.66 · 英译简中 · 8 个客户端槽 · AI 合批开启 · 关闭页面上下文。每次使用新的生产扩展配置，启动全文翻译后观察 8 秒，交换执行顺序，每侧 3 次取中位数。

| 指标 | [主干](https://github.com/FluentRead/FluentRead/tree/b1a73ecc3dfab56f4ef94895cd5ebf85aa258441) | [#1643](https://github.com/ArietidsZ/FluentRead/tree/a66c9407d6f77f4eb205c78725dcb18acf1d2610) |
| --- | ---: | ---: |
| Ground News 首屏新闻标题 | 3 次均未出现 | 1.10 s |
| Ars Technica 第一条出现的标题 | 0.97 s | 0.46 s |
| Hacker News 第一条出现的标题 | 1.05 s | 0.80 s |
| Hacker News 初始 25 个标题中出现短中文的数量 | 11 | 24 |
| Hacker News 页面请求数 | 18 | 10 |
| Ground News 页面请求数 | 25 | 51 |

![Hacker News, live production extension with local Qwen](images/1643-hn.png)

**交互单次复测**：Hacker News 翻译启动约 1.05 秒后滚动 1800 px，从滚轮动作到新视口首个标题译文用时 4417 → 484 ms。另一次在翻译期间悬停 MDN 的 `Syntax`，从按键到 `语法` 用时 5460 → 842 ms（从全文启动算起为 5968 → 1356 ms）。

**如何读数**：[计分脚本](bench/news-summary.py)记录启动时视口内标题的 DOM 身份或相同原文，统计其中出现含汉字、至多 100 字符译文的条目。双语插入会把后续标题推离视口。Ars 与 HN 为在线网页，`first_view_sha` 可识别标题列表变化。Ground News 直接访问返回 403，使用真实 HTML 和 6 份 CSS 回放，跳过图片和站点脚本。其 51 个请求包括导航和标签：相同时间里处理得更多，也消耗更多推理。

**提示与语义**：上述数字包含本机 Qwen 的非思考默认值和短提示变化。`fixed` 对照用显式 Auto 保留原提示，并在本机代理固定 `temperature: 0`、`reasoning_effort: none`。此时 Ars 反而慢了：首条短译文 530 → 2069 ms，3 次都把无人机噪音那条扩写成带标题的说明。默认设置下这条译作“FAA数据显示，随着送货无人机进入更多美国城市，噪音投诉激增”。HN 中 `SSH-only operating system for the Macintosh SE` 仍有修饰关系歧义。标题条数只衡量交付进度。后续[单行字幕提示及缓存隔离](ASR.md#qwen-字幕)另用 TED 的 46 个输入比较。

## 八并发

[TechPowerUp](https://www.techpowerup.com/) 和 [VideoCardz](https://videocardz.com/) 在自动化浏览器中返回 403。各取公开 RSS 的 8 条真实标题，交替排列，单条直连，关闭思考。`/props` 与 `/slots` 确认常驻服务只有一个推理槽。另启同模型、8 槽的 CPU 服务器单测并发，不改常驻服务配置。

| 16 条总耗时（秒） | 1 客户端 | 2 | 4 | 8 |
| --- | ---: | ---: | ---: | ---: |
| PolyStrata · GPU · 1 槽 | 2.34 | 2.02 | 2.07 | 2.13 |
| llama.cpp · CPU · 8 槽 | 27.36 | — | — | 16.35 |

第二行提升了吞吐，但首条完成从 1.28 s 推迟至 6.18 s。浏览器通过同源 HTTP/1.1 代理实际观察到的并发峰值为 6。两组实验都支持先发小批、再填满队列；不能从 CPU 行推算八槽 GPU 的性能。

## 复跑

分别构建上述两个提交的 Chrome 扩展。在包含 `bench` 的目录中执行（Node 22，Python 3，PowerShell）。本机服务使用 OpenAI 兼容的 `/v1/chat/completions`。脚本只访问公开网页，产生的本地原始记录包含页面文本。

```powershell
npm install --no-save playwright@1.66.0
npx playwright install chromium
$env:QWEN_URL = 'http://127.0.0.1:8090'
$env:BATCH = '1'
node bench/news.cjs ../main/.output/chrome-mv3 before ars hn
node bench/news.cjs ../pr/.output/chrome-mv3 after ars hn
python bench/news-summary.py before-ars.json after-ars.json before-hn.json after-hn.json
python bench/headlines.py 1 2 4 8
```

`FIXED=1`、`SCROLL=1050`、`HOVER=460` 分别用于独立对照。用 `ground` 作为站点参数可测当前页面；回放时将自己保存的 `news-ground.html` 和原文件名的 CSS 放在运行目录。完整页面和模型不随记录分发。CPU 对照使用 llama.cpp b13171，`-ngl 0 -np 8 -c 16384 --cache-ram 0 -cb -t 12`，把 `QWEN_URL` 指向其回环地址。

## 调度参考

| 项目 | 对这个选择的启发 |
| --- | --- |
| [Read Frog](https://github.com/mengxi-ream/read-frog/blob/644251777889cc420af61805ca099463427df293/src/utils/request/batch-queue.ts#L240-L269) | 下游排队时可以继续合批。这里先发两条，稳态最多四条，遵守原预算。 |
| [KISS Translator](https://github.com/fishjar/kiss-translator/blob/aa0fecbcd8bd9ac7d92f03c7b5b011064978bdab/src/libs/batchQueue.js#L36-L59) | 取消单条等待与取消共享请求要分开。 |
| [TWP](https://github.com/FilipePS/Traduzir-paginas-web/blob/50a92116542ab93524594cc210f4bf4e5d86a925/src/contentScript/pageTranslator.js#L487-L519) | 页面可见性和视口共同决定是否继续工作。 |
| [Linguist / Bergamot](https://github.com/translate-tools/linguist/blob/dcad45b5587d079a8a4aec8defdac34037fbbdf2/thirdparty/bergamot/src/frontend/BatchTranslator.ts#L136-L190) | 按模型和优先级分组，空闲 Worker 取下一批。 |
| [Firefox Translations](https://github.com/mozilla-firefox/firefox/blob/f7cee52be7d24c1734bd9800869398cff5e31541/toolkit/components/translations/content/translations-document.sys.mjs#L996-L1054) | 滚动时重新判断视口和优先级。小模型上还要限制已经排入生成队列的工作量。 |
