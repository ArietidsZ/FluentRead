"""Use the exact same samples and window boundaries as the browser run."""
import json
import os
from pathlib import Path
import sys
import time

if os.name == "nt":
    dirs = [p for root in sys.path for p in Path(root).glob("nvidia/*/bin") if p.is_dir()]
    os.environ["PATH"] = os.pathsep.join([*map(str, dirs), os.environ["PATH"]])
    handles = [os.add_dll_directory(str(d)) for d in dirs]

import numpy as np
from faster_whisper import WhisperModel


def transcribe(model, pcm):
    t = time.perf_counter()
    segments, _ = model.transcribe(pcm, language="en", beam_size=1, temperature=0.,
                                    condition_on_previous_text=False, word_timestamps=True)
    segments = list(segments)
    words = [(w.word, round(w.start * 1000), round(w.end * 1000)) for s in segments for w in s.words]
    return dict(text="".join(s.text for s in segments).strip(), words=words,
                ms=round((time.perf_counter() - t) * 1000, 2))


ted, jfk = (np.fromfile(name + ".pcm", dtype="<i2").astype(np.float32) / 32768 for name in ("ted", "jfk"))
assert len(ted) == 1_600_000 and len(jfk) == 176_000
for tag in sys.argv[1:]:
    spans = json.loads(Path(f"real-{tag}-webgpu.json").read_bytes())["rows"]
    t = time.perf_counter()
    model = WhisperModel("ct-" + tag.split("-")[0], device="cuda", compute_type="float16", local_files_only=True)
    load = round((time.perf_counter() - t) * 1000, 2)
    first = transcribe(model, jfk)
    rows = [dict(start=r["start"], end=r["end"], **transcribe(model, ted[r["start"]*16:r["end"]*16])) for r in spans]
    print(tag, load, first["ms"], sum(r["ms"] for r in rows))
    Path(f"real-{tag}-cuda.json").write_text(json.dumps(dict(loadMs=load, jfk=first, rows=rows), indent=2))
    del model
