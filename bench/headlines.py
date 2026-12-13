"""Replay the same syndicated headlines at 1, 2, 4 and 8 concurrent clients."""
import concurrent.futures as futures
import json
import os
from pathlib import Path
import sys
import time
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET


def titles(domain, file):
    path = Path(file)
    if not path.exists():
        url = f"https://news.google.com/rss/search?q=site%3A{domain}&hl=en-US&gl=US&ceid=US%3Aen"
        with urlopen(url, timeout=20) as r:
            path.write_bytes(r.read())
    return [item.text.rsplit(" - ", 1)[0] for item in ET.parse(path).findall("channel/item/title")]


server = os.getenv("QWEN_URL", "http://127.0.0.1:8090")
model = os.getenv("QWEN_MODEL", "qwen4-35b-a3b")


def translate(item):
    i, title = item
    params = dict(model=model, messages=[{"role": "user", "content": "Translate into Simplified Chinese. Return only the translation:\n\n" + title}],
                  stream=True, temperature=0, max_tokens=160, chat_template_kwargs={"enable_thinking": False})
    req = Request(server + "/v1/chat/completions", data=json.dumps(params).encode(),
                  headers={"Content-Type": "application/json"})
    start = time.perf_counter()
    first = None
    text = ""
    reasoning = ""
    with urlopen(req, timeout=95) as response:
        for line in response:
            if not line.startswith(b"data:") or b"[DONE]" in line:
                continue
            for choice in json.loads(line[5:])["choices"]:
                delta = choice.get("delta", {})
                reasoning += delta.get("reasoning_content") or ""
                text += delta.get("content") or ""
                if text and not first:
                    first = time.perf_counter()
    end = time.perf_counter()
    return {"i": i, "start": round((start-t0)*1000), "first": round((first-t0)*1000) if first else None,
            "end": round((end-t0)*1000), "output": text, "reasoningChars": len(reasoning)}


if __name__ == "__main__":
    rows = list(zip(titles("techpowerup.com", "news-tpu.xml"), titles("videocardz.com", "news-vcz.xml")))
    sample = [title for pair in rows[:8] for title in pair]
    assert len(sample) == 16
    t0 = time.perf_counter()
    print("warmup", translate((-1, rows[8][0])), flush=True)
    results = {}
    for n in map(int, sys.argv[1:] or [1, 2, 4, 8]):
        t0 = time.perf_counter()
        with futures.ThreadPoolExecutor(n) as pool:
            output = list(pool.map(translate, enumerate(sample)))
        results[str(n)] = output
        print(n, "total ms", max(r["end"] for r in output), "first wave [first, end]",
              [(r["first"], r["end"]) for r in output[:n]], "nonempty", sum(bool(r["output"]) for r in output), flush=True)
        Path("headline-runs.json").write_text(json.dumps({"input": sample, "results": results}, indent=2, ensure_ascii=False), encoding="utf8")
