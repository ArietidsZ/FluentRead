"""Recompute the browser and news figures from the public CSVs. Python 3.10+."""
from collections import defaultdict
import csv
from pathlib import Path
from statistics import median


def read(name):
    with Path(__file__).with_name(name + ".csv").open(encoding="utf8", newline="") as stream:
        return list(csv.DictReader(stream))


def midpoint(rows, key):
    return median(int(row[key]) for row in rows)


groups = defaultdict(list)
for row in read("reading"):
    variant, mode = row["run"].split("-")
    groups[variant.rstrip("123"), mode].append(row)
for (variant, mode), rows in groups.items():
    assert len(rows) == (1 if mode == "hide" else 3)
    assert all(row["final_view"] == row["translated_in_view"] for row in rows)
    keys = ["requests", "rendered", "final_view", "translated_in_view", "first_ms", "fifth_ms",
            "reading_cpu_ms", "reading_gpu_3d_ms", "tail_cpu_ms", "tail_gpu_3d_ms"]
    if mode == "hide":
        keys = ["new_while_hidden", "hidden_cpu_ms", "hidden_gpu_3d_ms", "next_visible_ms"]
    if mode == "skim":
        keys.append("next_visible_ms")
    print(variant, mode, len(rows), {key: midpoint(rows, key) for key in keys if all(row[key] for row in rows)})

for build in ["store", "dev2", "final", "shipC"]:
    rows = [row for row in read("hy-page") if row["build"] == build and row["selector"].startswith("#")]
    assert len(rows) == 4
    print(build, "Python requests / total ms", sum(int(row["requests"]) for row in rows), sum(int(row["ms"]) for row in rows))

mdn = read("mdn")
assert len(mdn) == 24 and all("§" not in row["translation"] for row in mdn)
print("MDN single call / code / all links", sum(r["requests"] == "1" for r in mdn),
      sum(int(r["code_nodes"]) for r in mdn), sum(int(r["links"]) for r in mdn))

workers = defaultdict(list)
for row in read("hy-worker"):
    workers[row["variant"]].append(row)
for variant, rows in workers.items():
    assert len(rows) == 44
    assert {r["item"]: r["input_sha"] for r in rows} == {r["item"]: r["input_sha"] for r in workers["single"]}
    print(variant, "cold / 6th / 44th completion ms:", next(r["cold_ms"] for r in rows if r["cold_ms"]),
          sorted(int(r["end_ms"]) for r in rows)[5], max(int(r["end_ms"]) for r in rows))

pages = read("news")
for site in ["ground", "ars", "hn"]:
    for variant in ["before", "final"]:
        rows = [r for r in pages if r["run"].startswith("run") and r["run"].endswith(variant + "-" + site)]
        assert len(rows) == 3
        print(site, variant, {key: midpoint(rows, key) if all(row[key] for row in rows) else "not in all runs"
                              for key in ("first_heading_ms", "short_han_headings", "sent")})
for row in pages:
    if row["hover_ms"] or row["post_scroll_ms"]:
        print(row["run"], "interaction ms", row["hover_ms"] or row["post_scroll_ms"])

requests = defaultdict(list)
for row in read("headline-requests"):
    requests[row["server"], row["clients"]].append(int(row["end_ms"]))
for key, ends in requests.items():
    assert len(ends) == 16
    print(*key, "first / last ms", min(ends), max(ends))

captions = read("captions")
for variant in ["old", "joined", "plain"]:
    rows = [r for r in captions if r["variant"] == variant]
    assert len(rows) == 46
    print(variant, "flagged / characters", sum(int(r["flag"]) for r in rows), sum(int(r["chars"]) for r in rows))
