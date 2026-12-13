# FluentRead · extension checks

**Same browser, same 1.8B model.** On Python’s tutorial, “Division” used to arrive alone and come back as “部门” (department). Translating the phrase around the inline code fixed the meaning and took one call instead of five.

![Python division translated as division and floor division, with the original code and link](images/browser-python.png)

[Before and after](browser.md) · [Try it on your Mac or PC](browser.md#复跑) · [Raw timings and scripts](bench/)

| Review | What to check |
| --- | --- |
| [#1644 · Hy-MT3 in Chrome](https://github.com/FluentRead/FluentRead/pull/1644) | [Reading and scrolling](browser.md#浏览器工作量). After a scroll, the next visible translation took 434 vs 1,048 ms. The very first title was 159 ms slower. |
| [#1639 · Short headings](https://github.com/FluentRead/FluentRead/pull/1639) | [MDN, Rust and Python](checks.md#1639). Six language errors across eight labels fell to zero. |
| [#1640 · Optional companion](https://github.com/FluentRead/FluentRead/pull/1640) | [Pair, translate, disconnect](acceleration.md#hy-mt). Same GGUF on CUDA and in Chrome, with a browser backup. |
| [#1641 · Offline models](https://github.com/FluentRead/FluentRead/pull/1641) | [OPUS](acceleration.md#opus), [Whisper](ASR.md) and [Kokoro](acceleration.md#kokoro). The fastest backend depends on the model. |
| [#1638 · Caption grouping](https://github.com/FluentRead/FluentRead/pull/1638) | [Seek through a pause](checks.md#1638). The phrase stays together; no subtitle during the silence. |
| [#1642 · TED player](https://github.com/FluentRead/FluentRead/pull/1642) | [Live playback](checks.md#1642). Bilingual and original-only modes on the current player. |
| [#1161 · Sentence learning](https://github.com/FluentRead/FluentRead/pull/1161) | [Split, undo, reapply](checks.md#1161). The optional learning tool is independent of playback grouping. |
| [#1643 · Visible stories first](https://github.com/FluentRead/FluentRead/pull/1643) | [News pages](news.md) and [single-line Qwen subtitles](ASR.md#qwen-字幕). Separate eight client slots from actual server parallelism. |
| [#1111 · Reading appearance](https://github.com/FluentRead/FluentRead/pull/1111) | [Save a font and reload](checks.md#1111). Restyling a translation sent zero new requests. |

## Quick check

Run `python bench/quick-check.py` and `node bench/mt-check.cjs` here. Both work offline, without weights or dependencies. The linked notes give the commands for a fresh run with real models. Times are observations on one Windows workstation with an RTX 5090. No Mac or NPU performance is inferred from them.

## Together

The browser and companion PRs both build on #1639. Review [the browser changes](https://github.com/ArietidsZ/FluentRead/compare/6a9b7cf27d8400a51ba58effaafa9e493f0576d3...0b691902b3bf3ba2b0d8eeb94e8dbc892cc66a75) or [the companion changes](https://github.com/ArietidsZ/FluentRead/compare/6a9b7cf27d8400a51ba58effaafa9e493f0576d3...982e06a810f0ec1141dac90398500c95453a703c) separately. The browser does not require the companion.

The nine PRs applied cleanly in the following order, starting from `b1a73ecc3`. Combined Git tree: `6d60289e3c779045aba9b931dd32f0ffeddd75e5`.

| #1111 | #1161 | #1638 | #1639 | #1640 | #1641 | #1642 | #1643 | #1644 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `4d699382e` | `2cef708e7` | `3d8b7ccf8` | `6a9b7cf27` | `982e06a81` | `a5015a1b6` | `7c05fa344` | `cdff9b73e` | `0b691902b` |

**Combined build:** 4,804 focused and architecture tests across 79 files passed, along with typecheck, Chrome, Firefox, userscript, manifest and registry checks. Some individual Windows checks used local path normalization for build tooling.

In Chrome, I paired CUDA without a browser model, downloaded the backup, then stopped the companion. The next trial switched to Chrome, removed the CUDA badge and measured the load. The following trial showed model reuse. On MDN, [the “chain” link](images/mdn-then.png) read “链式” on both paths. Chrome translated Python’s four paragraphs in four calls.
