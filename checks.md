# FluentRead browser checks

Windows · Chrome 160 · Simplified Chinese target. Run `pnpm build` on the linked PR, load `.output/chrome-mv3` unpacked and set the hover shortcut to **Ctrl**. Reading and subtitle translation used local Qwen4-35B-A3B.

## #1111

**[Reading appearance](https://github.com/FluentRead/FluentRead/pull/1111).** On the [Python tutorial](https://docs.python.org/3/tutorial/introduction.html#using-python-as-a-calculator), choose **System font → Save for site** and reload. The [saved preference](images/1111-site-font.png) persisted for `python.org`; code stayed monospace.

Hover over “Let’s try some simple Python commands” and press **Ctrl**. Switching **Browser default font** on and off restyled the translation with **zero new requests**. **Forget font** restored the site font on reload.

![Python tutorial with monospace code and a translated paragraph in the system font](images/1111-python.png)

## #1161

**[Sentence learning](https://github.com/FluentRead/FluentRead/pull/1161) · TED replay.** Enable **AI semantic segmentation** with Qwen4. Replay [TED’s English VTT cue](https://www.ted.com/talks/sir_ken_robinson_do_schools_kill_creativity) at 03:05.485 without punctuation: `that was it by the way thank you very much`. In **Sentence learning**, click **Split with AI → Next → Undo → Reapply AI split**.

Qwen split before “thank you very much”. Each sentence had its own translation; undo and reapply sent no new requests. At 01:10, Qwen put “curiously” in the second sentence; TED puts it in the first.

![The replayed cue became two sentences; the panel shows the first translation and Undo](images/1161-split.png)

Panel regression without a model: `pnpm exec vitest run tests/videoSentenceLearningComponent.test.ts -t "restores the pinned passage"`

## #1638

**[Caption grouping](https://github.com/FluentRead/FluentRead/pull/1638) · cached captions.** Play the [11-second JFK recording](https://github.com/ggml-org/whisper.cpp/blob/master/samples/jfk.wav) in **Bilingual** mode. After an initial cache miss, FluentRead saved and retrieved three speech-aligned Whisper Tiny cues. Seek to:

| Position | Observed |
| --- | --- |
| 3.60 s | “Ask not” appeared with its continuation and Chinese translation. |
| 4.85 s | Both lines disappeared during the pause. |
| 6.00 s | The translation returned without a second request. **Original only** showed just “What your country…” |

![One translation for the two parts of the JFK sentence at 3.60 seconds](images/1638-jfk.png)

**YouTube ASR replay.** Feed the two [TED cues](https://www.ted.com/talks/sir_ken_robinson_do_schools_kill_creativity) starting at 02:46.119 and 02:48.000 into the `kind=asr` handler. Both positions showed [the same bilingual sentence](images/1638-asr-replay.png) from one request. [Live YouTube](https://www.youtube.com/watch?v=VMj-3S1tku0) played, but `timedtext` was empty even with FluentRead disabled.

Playback regressions without a model: `pnpm exec vitest run tests/videoSubtitleTrackPriorityRuntime.test.ts`

## #1639

**[Short headings](https://github.com/FluentRead/FluentRead/pull/1639).** Select Hy-MT3 1.8B with automatic source detection. Hover over [MDN’s Syntax heading](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map#syntax) and press **Ctrl**. The `hnj` guess previously blocked translation; the heading now reads `句法`.

| Before | After |
| --- | --- |
| ![Syntax with retry and error controls](images/1639-before.png) | ![Syntax with the translation 句法](images/1639-after.png) |

Across eight labels from MDN, [Rust](https://rust-lang.org/learn/get-started/) and [Python](https://docs.python.org/3/tutorial/introduction.html#lists), language errors fell from six to zero. Hy-MT still translated the isolated name `Rust` as `锈` (corrosion).

## #1640

**[Local Companion](https://github.com/FluentRead/FluentRead/pull/1640).** With `llama-server` on PATH, run `node scripts/local-companion/hy-mt.mjs Hy-MT3-1.8B-Q4_K_M.gguf` using the [Hy-MT3 weights](https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF). Pair under **Advanced & Privacy → Edge AI**.

Try `Syntax` before downloading a browser copy. The [settings trial showed CUDA0 and 句法](images/1640-companion.png); [MDN hover](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map#syntax) also worked. Download the backup, stop the companion and try `3.1.3. Lists`. The browser took over and translated `Lists` as `列表`. Both paths agreed on six Python paragraphs.

## #1641

**[Downloaded models](https://github.com/FluentRead/FluentRead/pull/1641).** Download the OPUS Chinese–English pack. Hover over the first paragraph of [Python §3.1](https://docs.python.org/3/tutorial/introduction.html#using-python-as-a-calculator) and press **Ctrl**. The translation retained `Python` and the inline `>>>`. The reverse direction also worked on the [Chinese tutorial](https://docs.python.org/zh-cn/3/tutorial/introduction.html).

![OPUS preserves Python and the inline prompt in the translated paragraph](images/1641-opus.png)

**Offline Whisper.** Cache Whisper Tiny q4, take Chrome offline and pass [JFK audio](https://github.com/ggml-org/whisper.cpp/blob/master/samples/jfk.wav) to the production transcription worker as 16 kHz mono PCM. WebGPU and WASM returned identical text and timestamps, including “as” for the second “ask”. This check bypassed tab capture.

## #1642

**[Live TED playback](https://github.com/FluentRead/FluentRead/pull/1642).** Play [Do schools kill creativity?](https://www.ted.com/talks/sir_ken_robinson_do_schools_kill_creativity) with English captions and seek to **02:46**. The player showed both languages even though its HTML text track was disabled. Choose **Original only** in FluentRead’s player control. The next two captions stayed English-only.

![Ken Robinson’s live TED player showing the English caption and Qwen’s Chinese translation](images/1642-ted.png)
