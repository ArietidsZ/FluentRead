# FluentRead 本地翻译与朗读：第一次要等多久？

- [Hy-MT · #1640](#hy-mt) — On one RTX 5090, the paired CUDA service took **63.5 ms** per warm trial vs **410.5 ms** in Chrome. All six translations matched.
- [OPUS · #1641](#opus) — Keep WASM for this q8 pack. In paired diagnostic builds, requesting WebGPU raised the warm median from **403.5 to 4,392.5 ms**.
- [Kokoro](#kokoro) — WebGPU delivered the first PCM chunk in **90.5 ms** warm, but **3.84 s** including preparation on first use.

[逐段耗时与译文](bench/mt.json) · [逐句耗时与音频统计](bench/voice.json) · [复算](bench/mt-check.cjs) · [平台选择](#平台选择) · [复跑](#复跑)

Windows x64 · Ryzen 9 9950X · RTX 5090（驱动 621.40）· Chrome for Testing 160 · [llama.cpp b13171](https://github.com/ggml-org/llama.cpp/releases/tag/b13171)。模型已在本地，计时不含下载。翻译按[同六段 Python 教程](https://docs.python.org/3/tutorial/introduction.html#using-python-as-a-calculator)顺序串行英译中，热耗时取单次请求的中位数。

## Hy-MT

[#1640](https://github.com/FluentRead/FluentRead/pull/1640) 的[扩展试译](bench/mt-browser.cjs)使用同一个 [Hy-MT3 1.8B Q4_K_M](https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF/tree/02969629feae5b30a9c084179517a5de188f8862)。先在浏览器尚未下载时用伴侣翻译 [Syntax → 句法](images/1640-companion.png)，装好备用模型后测六段。停掉伴侣，确认 `fallback-browser` 和 `Lists → 列表`，再关掉伴侣重测。两次从发出试译消息到收到完整译文分别为 **63.5 / 410.5 ms**（比值 6.46，6/6 逐字相同）。[伴侣只接匹配模型的纯文本请求](https://github.com/ArietidsZ/FluentRead/blob/bd194771665fdd521da6ccfca4936f1aa0aec0e3/src/services/local-companion/translation.ts#L22-L65)。

这组对照测的是 #1640 单独构建。合入 [#1644 的新提示](browser.md)再试，同样六段中五段逐字相同，另一段的“未被定义 / 未定义”有差异。切断服务后，设置页的 CUDA 徽标消失，先显示浏览器模型加载时间，下一次显示模型复用。

另开新配置测浏览器 wllama，自动选择时 18 次 **434.8 ms**；禁用 GPU 后 6 次 **10,401.8 ms**。[静态 Worker 用单线程，并在可用时申请 WebGPU](https://github.com/ArietidsZ/FluentRead/blob/bd194771665fdd521da6ccfca4936f1aa0aec0e3/src/features/local-translation/offscreen/translation.worker.ts#L231-L253)。仅凭适配器可见无法确定实际卸载层数。

**[直连伴侣](bench/mt-bridge.cjs)**：另起进程，计到配对和能力发现完成；首个请求只译 `Syntax`。随后六段跑三轮，计 HTTP 往返到完整译文，不经过扩展。末列与上面六段浏览器译文逐字比对。

| llama-server 目标 | 启动至就绪 ms | 首请求 ms | 热 18 次 ms | 相同 |
| --- | ---: | ---: | ---: | ---: |
| CUDA0 | 1,353 | 50.76 | 51.8 | 14/18 |
| Vulkan0 | 3,082 | 1,109.39 | 50.6 | 18/18 |
| CPU | 982 | 75.85 | 588.0 | 13/18 |
| OpenVINO CPU | 5,170 | 135.88 | 1,231.6 | 3/18 |

这台机器选 CUDA：热耗时接近 Vulkan，启动到第一条结果约 **1.40 对 4.19 秒**。Vulkan 第一轮仍有一次 1,285.53 ms。首轮每段复用 18 个提示 token，后两轮复用 35–50 个。[采样种子固定为 42](https://github.com/ArietidsZ/FluentRead/blob/bd194771665fdd521da6ccfca4936f1aa0aec0e3/src/core/translation/localInference.ts#L60-L76)，仍会出现“返回浮点数 / 返回一个浮点数”等差异；逐字相同率不代表翻译质量。

## OPUS

[#1641](https://github.com/FluentRead/FluentRead/pull/1641) 固定[元数据版本](https://github.com/ArietidsZ/FluentRead/blob/a5015a1b648bf04503ba74bed71e6548a1ffdf13/src/features/local-translation/offscreen/translation.worker.ts#L209-L222)，并[保留扩展打包的 MJS](https://github.com/ArietidsZ/FluentRead/blob/a5015a1b648bf04503ba74bed71e6548a1ffdf13/src/features/local-translation/offscreen/translation.worker.ts#L125-L133)。双向包校验通过（238,991,573 字节）。首次试译第一段，随后从该段开始重跑六段：

| OPUS q8 | 首次 ms | 热 6 次 ms | 与正式构建逐字相同 |
| --- | ---: | ---: | ---: |
| PR 生产构建 · WASM | 977 | 519 | 基准 |
| 诊断构建 · WASM | 1,089 | 403.5 | 6/6 |
| 同一诊断构建 · 请求 WebGPU | 5,157 | 4,392.5 | 1/6 |

诊断版用临时元数据映射，两组只改 `device`。这组 q8 图保留 WASM；强制 `webnn-npu` 时虽有 `navigator.ml`，会话初始化仍报错 6。**检查译文也要看上下文**：[网页悬停](images/1641-opus.png)保留 `Python` 和内联 `>>>`，纯文本试译却把 `interpreter` 译成“口译”，把 `floor division` 译成“地面分区”。Hy-MT 也有未译的 `Division`。

[独立 ONNX Runtime CPU](bench/mt-ort.py) 用同一组 q8 权重，1 / 4 / 8 线程各 18 次，热中位数 **259.2 / 238.5 / 241.7 ms**。4 线程编码仅 1.53 ms，可先优化逐词解码。这里从现成 token 开始贪心解码，省去[扩展的重复惩罚](https://github.com/ArietidsZ/FluentRead/blob/a5015a1b648bf04503ba74bed71e6548a1ffdf13/src/features/local-translation/offscreen/translation.worker.ts#L380-L396)和调度，六段都与 WASM 有文字差异，不能直接折算成扩展提速。

## Kokoro

[生产版朗读 Worker](https://github.com/ArietidsZ/FluentRead/blob/a5015a1b648bf04503ba74bed71e6548a1ffdf13/src/features/local-tts/offscreen/tts.worker.ts#L556-L631) 缓存 [Kokoro 82M v1.1 zh FP32](https://huggingface.co/onnx-community/Kokoro-82M-v1.1-zh-ONNX/tree/6cc0f0d2ebe369a68b0df87c2b65c1af8c0ac3e3) 后断网。每个后端新建 Worker，先合成一句英语，再用 `af_maple`、`zf_001` 交替读四句中英文两轮。首块计到收到 PCM，完成计到 `done`。

| 后端 | 准备 ms | 首句首块 / 完成 ms | 热 8 句首块 / 完成中位数 ms | 生成 29.9 秒音频用时 | 实时率¹ |
| --- | ---: | ---: | ---: | ---: | ---: |
| WebGPU | 1,310 | 2,534 / 2,537 | 90.5 / 92 | 0.910 秒 | 0.030 |
| WASM | 858 | 3,738 / 5,238 | 4,499 / 6,007 | 47.691 秒 | 1.595 |

¹ 总耗时 ÷ 音频时长，小于 1 才能持续赶上播放。**连续朗读优先 WebGPU**；首次准备加首块仍需 3,844 ms（WASM 4,596 ms）。WASM 包含[线程让步等待](https://github.com/ArietidsZ/FluentRead/blob/a5015a1b648bf04503ba74bed71e6548a1ffdf13/src/shared/onnx/resources.ts#L7)。两端每句采样点数相同，24 kHz，RMS > 0.001、峰值 < 1；这些检查能排除静音，读音和自然度还需试听。

## 平台选择

下表是 **Hy-MT 的选型建议**。硬件实测限上面的 Windows 主机；MLX、FastFlowLM 只验证了[服务接口与模型 ID](https://github.com/ArietidsZ/FluentRead/blob/bd194771665fdd521da6ccfca4936f1aa0aec0e3/tests/localCompanionBridge.test.ts#L13-L56)。

| 平台 | 建议先试 |
| --- | --- |
| Windows / Linux 显卡 | NVIDIA 先 CUDA；Radeon 在支持的驱动上对比 HIP/ROCm 与 Vulkan；Intel Arc / 核显对比 SYCL 与 Vulkan。[按显卡选构建](https://github.com/ggml-org/llama.cpp/blob/b13171/docs/build.md)，用 `LLAMA_SERVER` 切换。 |
| Intel NPU | [OpenVINO](https://github.com/ggml-org/llama.cpp/blob/b13171/docs/backend/OPENVINO.md) 先查 `llama-server --list-devices`。[启动器](https://github.com/ArietidsZ/FluentRead/blob/bd194771665fdd521da6ccfca4936f1aa0aec0e3/scripts/local-companion/hy-mt.mjs#L33-L87) 按 NPU、各 GPU、默认设备尝试；可设 `GGML_OPENVINO_DEVICE=NPU` 单测。本机 GPU 启动失败后回到 CPU，表中单测固定为 CPU。 |
| AMD Ryzen AI NPU | [FastFlowLM ≥ 1.0.14](https://fastflowlm.com/docs/models/hy-mt3/)：`flm serve hy-mt3-flash:1.8b`，伴侣接 `--server-port 52625 --model hy-mt3-flash:1.8b`。它使用自己的量化包，每次请求重建 KV。 |
| Apple Silicon | GGUF 先试 llama.cpp Metal，已有 [MLX 版](https://huggingface.co/netprojects/Hy-MT3-1.8B-MLX-4bit) 用 [mlx_lm.server 接伴侣](https://github.com/ArietidsZ/FluentRead/blob/bd194771665fdd521da6ccfca4936f1aa0aec0e3/docs/en/config/translation-engines.md#L58-L63)。[MLX](https://github.com/ml-explore/mlx) 的 CPU/GPU 路径不等于 ANE；要验证神经引擎需另做 [Core ML](https://developer.apple.com/documentation/coreml/mlcomputeunits) 适配并检查实际算子分配。 |
| Android | 先确认浏览器能运行扩展及回环配对。可按 [NDK / Termux 指南](https://github.com/ggml-org/llama.cpp/blob/b13171/docs/android.md) 独立测 arm64 CPU，再在兼容 Adreno 上试 [OpenCL](https://github.com/ggml-org/llama.cpp/blob/b13171/docs/build.md#opencl)，记录持续运行时的内存和降频。 |

## 复跑

**只核数字**：在本仓库运行 `node bench/mt-check.cjs`，无需下载模型。`ms` 按原顺序排列，`out` 是对应模型 `outputs` 的从零起始下标，`bridgeCacheN` 为四组相同的缓存计数。

**重新测量**：分别在 [#1640 源码](https://github.com/ArietidsZ/FluentRead/tree/bd194771665fdd521da6ccfca4936f1aa0aec0e3)（`fr1640`）和 [#1641 源码](https://github.com/ArietidsZ/FluentRead/tree/a5015a1b648bf04503ba74bed71e6548a1ffdf13)（`fr1641`）运行 `pnpm install --frozen-lockfile`、`pnpm build`。在含这两个目录和 `bench/` 的目录下执行，Node 22，`llama-server` 在 PATH。浏览器从固定版本下载，可设 `MT_MIRROR` 为同结构 HTTPS 镜像。

```sh
npm install --no-save playwright@1.66.0
npx playwright install chromium
python -m pip install huggingface_hub onnxruntime==1.32.0 numpy==2.5.5
hf download tencent/Hy-MT3-1.8B-GGUF Hy-MT3-1.8B-Q4_K_M.gguf --revision 02969629feae5b30a9c084179517a5de188f8862 --local-dir weights
node bench/mt-bridge.cjs fr1640 weights/Hy-MT3-1.8B-Q4_K_M.gguf
node bench/mt-browser.cjs fr1640 paired weights/Hy-MT3-1.8B-Q4_K_M.gguf
node bench/mt-browser.cjs fr1640 hy
node bench/mt-browser.cjs fr1640 cpu
node bench/mt-browser.cjs fr1641 opus
node bench/voice-run.cjs fr1641
hf download Xenova/opus-mt-en-zh tokenizer.json onnx/encoder_model_quantized.onnx onnx/decoder_model_merged_quantized.onnx --revision 046f55aec303cdee3e0318604406d4df20f1e8ea --local-dir opus
python bench/mt-ort.py opus
```

[浏览器脚本](bench/mt-browser.cjs)另接受 `opus-webgpu`、`opus-webnn-npu`，在 PR 构建的临时副本里只改设备，保留正式版元数据修复。[朗读脚本](bench/voice-run.cjs)可追加 `webgpu` 或 `wasm` 单测，核对 Worker 返回的后端和每段 PCM。
