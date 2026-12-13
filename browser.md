# Hy-MT3 1.8B · Chrome extension only

**On the Python tutorial, the same model saw “Division” in context instead of a single word.** Four paragraphs went from 11 local calls to 4. The division paragraph went from 1463 to 930 ms, with the link and operators still in place. No companion, no cloud fallback.

[Page results](bench/hy-page.csv) · [Translation samples](bench/hy-samples.csv) · [Reading traces](bench/reading.csv) · [Worker timings](bench/hy-worker.csv) · [Reproduce](#复跑)

## 同一个页面，同一份权重

Chrome for Testing 160 · Windows · Ryzen 9 9950X · RTX 5090 · 新配置 · 自动识别 → 简体中文。对比 [Chrome 商店版 0.0.43](https://chromewebstore.google.com/detail/djnlaiohfaaifbibleebjggkghlmcpcj) 与[浏览器改动](https://github.com/ArietidsZ/FluentRead/tree/97968703aaccc8828287d845489a73341bf51acb)。两边均由扩展校验 [Hy-MT3 1.8B Q4_K_M](https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF/tree/02969629feae5b30a9c084179517a5de188f8862)，自动推理路径，`shader-f16` 和 JSPI 可用。计时不含下载。

**0.0.43 · 五次调用** — `Division (` 和 `floor division` 被分开发给模型。

![Python tutorial: Division mistranslated as a department](images/store-python.png)

**新版本 · 一次调用** — 只把同段可翻译文字和短序号送给模型。原链接和代码留在页面。标记丢失、乱序或空项时沿用原先逐段翻译，不缓存损坏的整包。

![Python tutorial: division, floor division and the three operators](images/browser-python.png)

在 [Python 教程](https://docs.python.org/3/tutorial/introduction.html#numbers) 中按 Ctrl 悬停，测到译文进入 DOM 为止，以下为每段一次：

| 段落 | 0.0.43 | 改动后 | 观察 |
| --- | ---: | ---: | --- |
| 解释器提示符 | 924 ms | 830 ms | 保留 `Python` 和 `>>>` |
| 除法 | 1463 ms | 930 ms | “部门 / 地板除法” → “除法 / 向下取整” |
| 幂 | 340 ms | 568 ms | “操作员” → “运算符” |
| 赋值 | 461 ms | 552 ms | 两版均保留 `=` |
| 合计 | 3188 ms | 2880 ms | 少 7 次请求；短句并非都更快 |

[MDN](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map) 的 `Syntax` 从 9.5 s 未显示变为 359 ms 显示“语法”，其中自动检测修复来自 [#1639](https://github.com/FluentRead/FluentRead/pull/1639)。全文翻译 Hacker News 期间在另一页按 Ctrl，0.0.43 在 9 s 内没有显示，新版 827 ms。两次测量都让两页保持可见。已有开发组合 (`dev2` / `dev`) 的对应交互为 832 ms，不能把全部差异归给优先队列。

## 译文对照

官方[提示模板](https://huggingface.co/tencent/Hy-MT3-1.8B/blob/main/README.md)要求中文提示使用中文语言名。改为“简体中文”或“繁体中文”，为 `ASRock`、`OCaml` 一类大小写混写的名称提供少量术语提示。后台按新提示版本区分缓存。

[九个例子](bench/hy-samples.csv)来自同一组 44 条公开文本：Python 6、两家科技媒体 RSS 16、HN 12、MDN 10。纯文本直接送 Worker；Google 只用于离线对照资料的制作。没有把被测网页的浏览行为发给 Google。

`Zinc` 从“锌”恢复成项目名，GTA VI 的 `finishing` 不再被添成“完成预购”。但 `Big Battlemage` 仍译作“大战法师”，`Judas` 和 `Lean` 仍有歧义。Google 保留了 `Big Battlemage`，也把 `floor division` 直译为“楼层除法”。

### MDN 的代码和链接

MDN 的完整句能译出“Array 实例的 map() 方法”。网页中 `map()` 和 `Array` 各有独立节点，逐段翻译成了“这个 map() 方法 Array 实例…”。即使编号顺序正确，模型也可能把 `get()` 译成实例、把 `Map` 译成方法。现在只对这种 API 句型把 `method of … instances` 表达成同序的插入语，让代码保持原位。中文省略独立的句首 `The` 时将首槽译作“该”。

![Live MDN paragraph with map() and the Array link in place](images/mdn-map.png)

[最终提交](https://github.com/ArietidsZ/FluentRead/tree/0b691902b3bf3ba2b0d8eeb94e8dbc892cc66a75) 实测 [24 个 MDN 页面](bench/mdn.csv)，**22 个首段只调用一次**。对照原文和译文，79 处代码的文字和顺序、34 处链接的目标均一致。

- `Promise.then` 从 7 次调用降到 1 次。仅放宽长度时，`chain` 的链接只套住了“将”字。把单词紧贴结束标记后，[实际链接落在“链式”上](images/mdn-then.png)。`String.replace` 从 9 次降到 1 次，`pattern` 与 `replacement` 的替换方向正确。
- `Array.splice` 和 `Array.slice` 没有得到可回填的完整结果，退回逐段翻译，分别用了 5、10 次调用。前者把 `in place` 误译为“到位”。`Promise.any` 也有英文残留。调用次数与结构完整性不能代替语义判断。

上表和下面的阅读测试来自 `97968703a`（`final`），其后修改了 CPU 回退和行内片段处理。`hy-page.csv` 的 `shipC` 是最终提交的复测，Python 四段仍各一次，共 2,930 ms。

## 浏览器工作量

**首条慢了 159 ms，第五条早了约 1 秒。** 视口模式缩小到屏外 160 px；滚动中只派发一个候选，停下后允许再预取一个。两版每轮都译完了最终视口内的标题。

![First and fifth titles, and the first visible translation after scrolling](images/hy-reading.svg)

| 任务 · 中位数 | 0.0.43 | 浏览器改动 |
| --- | ---: | ---: |
| 不滚动 · 第一条 / 第五条出现 | 372 / 3100 ms | 531 / 2086 ms |
| 不滚动 · 请求 / 最终屏内译出 | 22 / 11 of 11 | 16 / 11 of 11 |
| 不滚动 · CPU / GPU 3D 时间 | 6182 / 2677 ms | 4361 / 1747 ms |
| 滚动结束 → 下一条屏内译文 | 1048 ms | 434 ms |
| 滚动 · 请求 / 最终屏内译出 | 32 / 12 of 12 | 23 / 12 of 12 |
| 滚动 · CPU / GPU 3D 时间 | 9144 / 3365 ms | 5893 / 2455 ms |
| 滚动后另看最后 3 s · CPU / GPU 3D 时间 | 601 / 336 ms | 25 / 0 ms |

**切换标签页，另测一次。** 翻译启动约 830 ms 后切走，留 2.4 s 让在途工作结束，再观察 3.2 s。发布版又派发 6 次，CPU / GPU 3D 计时 1228 / 719 ms；新版没有新派发，计时 28 / 0 ms。返回 547 ms 后出现下一条屏内译文，最后 11/11 都有翻译。发布版已在后台译完整屏。显式整页任务会继续执行。

固定一份 30 条的真实 Hacker News HTML / CSS，视口 1440 × 900。每轮在临时 Chrome 配置内加载一次模型，空闲 1.8 s，阅读 16 s，再观察 3 s。滚动组从 950 ms 开始连续 7 次滚动，每次 180 px，间隔约 85 ms，最后一次等待结束后计响应。按动作交替两个版本，各 3 轮取中位数。双语排版会把后续标题推下去，故另数结束时屏内是否有译文。请求数包含标签页标题，首条和第五条按译文进入页面的时间排序；工作量取 16 s 窗，末尾 3 s 单列。

[CPU 计时](bench/browser-work.cjs)取本次 Chrome 进程树的累计 CPU 时间差，包含页面、渲染和扩展；[GPU 计时](bench/gpu-time.py)只取该 Chrome GPU 进程在 Windows `GPU Engine` 的 3D 引擎运行时间差。各引擎可能重叠。共用机器上的其他服务未停用，时间会受调频和争用影响。这里比较的是完成同一阅读任务所需的工作量，不能换算为瓦时或风扇噪声。

## 为什么保持一个热模型

同一台机器上直接向生产 Worker 连续提交 44 条，先用一条 Python 短句预热。单次测量，从开始提交到最后一条完成：

| 版本 | 首次，含加载 | 热 6 条 | 热 44 条 |
| --- | ---: | ---: | ---: |
| 0.0.43 | 2.88 s | 3.65 s | 23.90 s |
| 既有开发组合，单路 | 2.99 s | 2.59 s | 17.61 s |
| 本次浏览器版本，单路 | 3.32 s | 2.67 s | 17.07 s |

热路径相对发布包的改善，大部分在开发版已有。单独放开 Worker 串行队列，保持每槽 2048 上下文，在同一开发组合上实测双路 73.19 s、四路 106.51 s。`parallel2` / `parallel4` 是诊断构建；`cn` / `hans` / `en` 只更换目标语言提示。实际扩展保持一个模型，交互先于排队的全文段落，连续 3 次交互后给正文一次机会。

Chrome 的 WebGPU 无法指定 Apple Neural Engine。此机默认没有 `navigator.ml`；[WebNN](https://webmachinelearning.github.io/webnn/) 也不是现有 GGUF 引擎的设备开关。[Chromium 的 Core ML 实现](https://chromium.googlesource.com/chromium/src/+/main/services/webnn/coreml/graph_impl_coreml.mm)可以让系统选择计算单元。没有依据把滚动请求强行切给第二套模型。[可选原生服务与平台说明](acceleration.md#平台选择)。

## 复跑

**在 Mac 或 Windows 上，只装 [#1644](https://github.com/FluentRead/FluentRead/pull/1644) 的扩展**：选择混元 1.8B，下载完成后在试译框输入一段，按 `⌘ Enter` 或 `Ctrl + Enter`。再换一句按同一快捷键。第一次显示总耗时和模型加载部分；再次使用同一实例时显示“已复用模型”。编辑会清掉旧结果，也能取消尚未返回的请求。

![Cold trial includes the measured load time](images/trial-cold.png)
![A second trial reuses the same model](images/trial-warm.png)

**核数字**：`python bench/quick-check.py`，只读 CSV，无需模型。**实跑**：在源码下 `pnpm install --frozen-lockfile`、`pnpm build`，在含本目录 `bench` 的目录执行以下命令。每次独立建浏览器配置，默认重新下载 1.35 GB；可用 `MT_MIRROR` 指向同结构 HTTPS 镜像。

```sh
npm install --no-save playwright@1.66.0
npx playwright install chromium
node bench/hy-page.cjs ../FluentRead/.output/chrome-mv3 local read
node bench/hy-page.cjs ../FluentRead/.output/chrome-mv3 local settings
node bench/hy-worker.cjs ../FluentRead/.output/chrome-mv3
```

`hy-worker.cjs` 默认跑 [Python 六段](bench/mt.json) 三轮，可传自备的 JSON 字符串数组。`hy-page.cjs` 可将 `read` 换为 `mdn`、`action`、`docs`、`scroll`、`screen`、`skim` 或 `hide`。默认访问在线页面；做同页对照时把 HN 首页另存为 `hn.html`，样式表存为 `hn.css`，设置环境变量 `HN_SOURCE=hn`。本轮 HTML SHA-256 前 16 位为 `1202d847cdb7ccff`。`hide` 另设 `MT_NATURAL_TABS=1`（Node 22.23.5），使 Playwright 不再模拟所有标签页都有焦点，测试会核对浏览器实际可见状态。`python bench/reading-summary.py hy-local-screen.json` 可导出精简记录。Windows 可读取分进程 GPU 计数器；Mac 建议先比较屏内覆盖、响应和多余请求。

`mdn` 默认检查第一组。另两组分别把环境变量 `MDN_PAGES` 设为下面的一行，每次换一个记录名（如 `local2`、`local3`）。

```text
Array/find,Array/reduce,Array/join,String/includes,String/replace,Map/has,Set/add,RegExp/test
String/replaceAll,Promise/all,Promise/any,Promise/race,Array/splice,Map/set,Array/slice,Array/flatMap
```

页面路径相对于 [MDN JavaScript 内置对象](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects)，[MDN contributors · CC BY-SA 2.5](https://developer.mozilla.org/en-US/docs/MDN/Writing_guidelines/Attrib_copyright_license)，CSV 中的派生译文沿用该许可。
