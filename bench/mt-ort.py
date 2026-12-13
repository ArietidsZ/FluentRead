"""OPUS EN→ZH q8 CPU microbenchmark: pass the pinned folder containing tokenizer.json and onnx/."""
import json
from pathlib import Path
import sys
from time import perf_counter

import numpy as np
import onnxruntime as ort

root = Path(sys.argv[1])
data = json.loads(Path(__file__).with_name("mt.json").read_bytes())
inputs = data["opus"]["ort"]["inputIds"]
vocab = json.loads((root / "tokenizer.json").read_bytes())["model"]["vocab"]


def decode(ids):
    # The pinned Marian Unigram vocabulary uses Metaspace; clean up commas for this corpus.
    return "".join(vocab[i][0] for i in ids).replace("▁", " ").replace(" ,", ",").strip()


assert [decode(ids[:-1]) for ids in inputs] == data["texts"]
for threads in (1, 4, 8):
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = threads
    opts.inter_op_num_threads = 1
    opts.log_severity_level = 3
    start = perf_counter()
    enc, dec = [ort.InferenceSession(str(root / "onnx" / f"{name}_quantized.onnx"), opts,
                                    providers=["CPUExecutionProvider"])
                for name in ("encoder_model", "decoder_model_merged")]
    load_ms = round((perf_counter() - start) * 1000, 2)
    keys = [x.name for x in dec.get_inputs() if x.name.startswith("past_key_values")]
    rows = []
    for src in [inputs[0]] + inputs * 3:
        start = perf_counter()
        x = np.array([src], dtype=np.int64)
        mask = np.ones_like(x)
        state = enc.run(None, {"input_ids": x, "attention_mask": mask})[0]
        enc_ms = round((perf_counter() - start) * 1000, 3)
        cache = {key: np.empty((1, 8, 0, 64), dtype=np.float32) for key in keys}
        tokens, token = [], 65000
        for step in range(250):
            logits, *kv = dec.run(None, dict(input_ids=np.array([[token]], dtype=np.int64),
                encoder_attention_mask=mask, encoder_hidden_states=state,
                use_cache_branch=np.array([step != 0]), **cache))
            token = int(logits[0, -1, :65000].argmax())
            if token == 0:
                break
            tokens.append(token)
            for key, value in zip(keys, kv, strict=True):
                if step == 0 or ".decoder." in key:
                    cache[key] = value
        ms = round((perf_counter() - start) * 1000, 2)
        assert 3 < len(tokens) < 250 and token == 0
        rows.append({"ms": ms, "encoderMs": enc_ms, "output": decode(tokens)})
    print(json.dumps({"threads": threads, "loadMs": load_ms, "first": rows[0], "rows": rows[1:]},
                     ensure_ascii=False))
