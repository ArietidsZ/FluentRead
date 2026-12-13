"""Reduce news.cjs traces to comparable, text-free timing records."""
import csv
import hashlib
import json
from pathlib import Path
import sys


def compact(row):
    tail = row["input"].split("\n")[-1]
    if not tail.startswith("[["):
        return None
    return len(json.loads(tail))


def stats(path):
    data = json.loads(path.read_bytes())
    limit = data["duration"]
    trace = [t for t in data["trace"] if t["at"] <= limit]
    rows = [r for r in data["rows"] if r["at"] <= limit]
    finished = [r for r in rows if r.get("end", limit + 1) <= limit]
    titles = data["view"]
    # Ground News duplicates a headline for different breakpoints. Match the
    # original visible text rather than the DOM index of the first duplicate.
    def rendered(item, start=0):
        return next((t["at"] for t in trace if t["at"] >= start and t["title"] >= 0
                     and (t["title"] == item["i"] or t["context"].startswith(item["source"] + "\n"))
                     and 0 < t["length"] <= 100 and t["y"] >= 0), None)
    times = [rendered(v) for v in titles]
    seen = [t for t in times if t is not None]
    signature = hashlib.sha256("\n".join(v["source"] for v in titles).encode()).hexdigest()[:12]
    scroll = data.get("scroll")
    scroll_ms = None
    if scroll:
        hits = [t["at"] - scroll["at"] for t in trace if t["at"] > scroll["at"]
                and 0 <= t["y"] < 900 and t["length"] <= 100 and t["title"] >= 0
                and any(t["title"] == v["i"] for v in scroll["view"])]
        scroll_ms = min(hits, default=None)
    return {
        "run": path.stem, "first_view_sha": signature, "fixed": int(data["fixed"]), "batch": int(data["batch"]),
        "ms": limit, "peak": data["peak"], "sent": len(rows), "done": len(finished),
        "indexed_sizes": " ".join(str(n) for r in rows if (n := compact(r))),
        "han_nodes": len(trace), "over_100": sum(t["length"] > 100 for t in trace),
        "headings": len(times), "short_han_headings": len(seen), "top_heading_ms": times[0] if times else None,
        "first_heading_ms": min(seen, default=None), "last_seen_ms": max(seen, default=None),
        "first_5_ms": sorted(seen)[4] if len(seen) >= 5 else None,
        "first_20_ms": sorted(seen)[19] if len(seen) >= 20 else None,
        "heading_ms_by_y": " ".join(str(t) if t else "-" for t in times),
        "post_scroll_ms": scroll_ms, "hover_ms": data["interaction"]["ms"] - data["interaction"]["at"] if data.get("interaction") else None,
    }


if __name__ == "__main__":
    results = [stats(Path(name)) for name in sys.argv[1:]]
    out = csv.DictWriter(sys.stdout, fieldnames=results[0].keys(), lineterminator="\n")
    out.writeheader()
    out.writerows(results)
