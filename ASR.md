# Whisper：同一段录音，两种时间戳

**100 s of TED, same audio windows:** Whisper Small took 6.56 s in FluentRead’s WebGPU worker and 2.32 s in standalone faster-whisper on CUDA. Word timestamps show why text-only merging misses a duplicate at 11.2 s.

[汇总 CSV](bench/asr-summary.csv) · [逐窗耗时、文本 SHA-256 和全部时间戳](bench/asr-windows.csv) · [复跑脚本](bench/)

## 实测

Windows · RTX 5090 · Chrome for Testing 160。[#1641](https://github.com/FluentRead/FluentRead/pull/1641) 的生产版扩展缓存模型后断网，直接向转写 Worker 送入 PCM，返回分段时间戳。CUDA 用独立的 faster-whisper / CTranslate2，开启词级时间戳，尚未接入扩展。

每组先加载，再转写 [JFK 11 秒](https://github.com/ggml-org/whisper.cpp/blob/master/samples/jfk.wav)，最后串行处理 [TED 前 100 秒](https://www.ted.com/talks/sir_ken_robinson_do_schools_kill_creativity)。两端指定英语、单束解码。表中为单次墙钟时间，TED 列只加总各窗调用。

| 模型 | 后端（编码器 / 解码器） | 加载 ms | JFK 首次 ms | TED 总计 ms | TED 原始时间戳 | 与字幕相差的编辑次数 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Tiny | WebGPU q4 / q4 | 755 | 776 | 4,305 | 31 段 | 84 |
| Tiny | CUDA FP16 | 312.90 | 802.45 | 1,454.01 | 293 词 | 67 |
| Base | WebGPU q4 / q4 | 1,025 | 846 | 3,882 | 30 段 | 38 |
| Base | CUDA FP16 | 411.11 | 741.70 | 647.56 | 240 词 | 39 |
| Small | WebGPU FP32 / q4 | 1,509 | 603 | 6,560 | 31 段 | 27 |
| Small | CUDA FP16 | 954.86 | 569.17 | 2,323.05 | 264 词 | 25 |

[计分](bench/score.py)取 [TED 编辑字幕](https://hls.ted.com/project_masters/1253/subtitles/en/full.vtt) 中起点早于 100 秒的完整条目（末条到 100.535 秒），去括号提示、统一大小写和标点后共 249 词。重叠窗只删除首尾完全相同的最多 12 词，再数对齐字幕所需的增、删、替换。口语和编辑稿的差异也计入。

## 三处可以复核的差异

- **JFK · Tiny**：WebGPU 给出 3 段，第二个 `ask` 在 5.12–10.36 秒的长段里被写成 `as`。CUDA 返回 22 个词，两个 `ask` 分别在 2.30–3.78 和 8.24–8.62 秒。
- **TED · Small**：两端第一窗末尾都是 `I'm living`，第二窗开头都是 `I'm leaving`。CUDA 把 `living` 标在 11.20–11.38 秒，下一窗从 10.80 秒开始，`leaving` 落在 **11.22–11.38 秒**。同一段声音被拼了两次，逐字去重抓不到。时间戳也需要检查：Tiny 有 8 个词、Small 有 4 个词起止相同。
- **互换窗口**：Tiny 默认 10 秒 × 12 窗；Small 首窗 12 秒、后续最长 26 秒，共 5 窗。把 Tiny 放到长窗，WebGPU 输出从 275 词降到 199 词，35.6–61.6 秒窗在 `Don't you?` 就停了，漏掉晚餐聚会那句；[Tiny 英语上限为 64 个新 token](https://github.com/ArietidsZ/FluentRead/blob/399c84b5b2c230cb5b42660141546917a1cb3e9d/src/features/video-subtitle/offscreen/transcriptionOptions.ts)。反过来，Small 换短窗后编辑次数从 27 / 25 增至 34 / 37（WebGPU / CUDA）。

## 字幕显示

将浏览器的识别结果和同一段 PCM 交给[播放器的停顿对齐与稳定逻辑](bench/timeline.cjs)。Base、Small 各产生 25 个语音区间。两者都把同两句话的末尾切了出来，例如 Small 在 **23.20 s** 切出 `to talk about.`，**31.04 s** 又切出 `in all the people here.`。这两个片段单独翻译时缺少前面的动词或并列项。

[#1638](https://github.com/FluentRead/FluentRead/pull/1638) 接回紧邻的短句尾后，两组都变成 **23 条不同的待译文本**，25 个区间的起止时间逐个相同。Tiny 这段录音的 21 个区间未触发该规则；断句无法补回识别时漏掉的词。[JFK 停顿回放](checks.md#1638)也检查了仅原文模式。

## Qwen 字幕

原先，为保留静音，两段语音的译文在播放时间轴中各有一份。把这条时间轴直接当成邻句参考时，同一句也被发给模型两次。现在 [#1638](https://github.com/ArietidsZ/FluentRead/commit/3d8b7ccf86194c2502ffcf6ade68c3778fb022d4) 在参考中只放一份合并句，保留说话者真正重复的原句。[#1643](https://github.com/ArietidsZ/FluentRead/commit/cdff9b73ef3b3e51688dd81503bdb1c0411ff799) 则只为本机 Qwen4-35B-A3B 的默认直译请求区分字幕和网页提示。

用 Chrome 捕获的请求模板重放 Base 和 Small 的 23 + 23 条输入，`temperature=0`、`reasoning_effort=none`。对照的是同一个 100 秒片段的两种识别结果。下表统计未经清洗的模型输出；[逐条记录](bench/captions.csv)保留提示及输出哈希。相同请求复用结果。

| 模型拿到的参考与指令 | 格式异常 / 46 | 返回字符总数 |
| --- | ---: | ---: |
| 播放时间轴 + 网页提示 | 21 | 4626 |
| 合并句单次参考 + 网页提示 | 20 | 3154 |
| 合并句单次参考 + 单行字幕提示 | 0 | 769 |

主要改善来自最后一行指令。例如 `They think, oh my God, why me?` 得到“他们会想，天哪，怎么偏偏是我？”。[脚本](bench/captions.cjs)将换行、`#`、代码块、cue 编号、加粗前缀、`翻译：` 或无汉字记为异常。**单行不代表译对**：Small 的 `My wife.` 识别错误仍译成了“我妻子”，也有一句把“他们脸上的血色”错译成“你脸上的血色”。

在组合构建中，通过 Chrome 的字幕缓存重放同一音轨和识别结果。Base、Small 的两对合并句均在前后两个时间位置显示相同的单行中文；四次实际请求与重放脚本生成的相应提示和译文逐字一致。

## 复跑

在 [#1641 源码](https://github.com/ArietidsZ/FluentRead/tree/399c84b5b2c230cb5b42660141546917a1cb3e9d) 下执行 `pnpm install --frozen-lockfile`、`pnpm build`。把下列脚本从 [bench](bench/) 复制到空目录，在该目录运行（PowerShell，Node 22.23.5、Python 3.12、FFmpeg 9.0.2、CUDA 12）。

```powershell
$env:FR_BUILD = (Resolve-Path ../FluentRead/.output/chrome-mv3).Path
npm install --no-save playwright@1.66.0
npx playwright install chromium
python -m pip install faster-whisper==1.2.1 ctranslate2==4.9.3 nvidia-cublas-cu12==12.9.2.10 nvidia-cudnn-cu12==9.29.0.40

python asr-inputs.py
node browser-asr.cjs --windows tiny base small
python models.py tiny base small
node browser-asr.cjs tiny base small tiny-small small-tiny
python native-asr.py tiny base small tiny-small small-tiny
python score.py ted-en.vtt "real-*.json" --windows asr-windows.csv > asr-summary.csv
```

[输入脚本](bench/asr-inputs.py)按顺序拼接 [TED 音轨](https://hls.ted.com/project_masters/1253/index-f8-a1.m3u8) 的前 17 片，生成 16 kHz 单声道 s16le，并校验两段 PCM 和字幕。[模型脚本](bench/models.py)按固定版本下载并校验权重。Base 用与 Small 相同的窗口另行运行；浏览器版正确识别了 JFK 的第二个 `ask`。

`tiny-small` 表示 Tiny 模型用 Small 的窗。此录音没有触发[停顿切分](https://github.com/ArietidsZ/FluentRead/blob/399c84b5b2c230cb5b42660141546917a1cb3e9d/src/features/video-subtitle/local-media/audioDecoder.ts)，相邻窗重叠 1.2 秒。[浏览器](bench/browser-asr.cjs)写出 `real-*-webgpu.json`，[原生脚本](bench/native-asr.py)读取相同边界。`rows[].start` 加上 `segments[].startMs` 或 `words[]` 中的相对毫秒数就是原音频位置；CSV 的 `relative_intervals_ms` 每项为 `起点:终点`。

重放断句：另取[播放器源码](https://github.com/ArietidsZ/FluentRead/tree/3d8b7ccf86194c2502ffcf6ade68c3778fb022d4)并安装依赖，在上述结果目录执行 `node timeline.cjs ../fr1638 tiny base small`。输出 `aligned-*.json` 包含识别、播放和参考三组记录。`node captions.cjs ../fr1638` 可核对提示哈希；加 `--run` 会把提示发给本机 `127.0.0.1:8090` 的兼容服务，输出同结构 CSV。
