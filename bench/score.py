"""Compare matched Whisper windows against TED's edited captions. No external packages."""
import argparse
import csv
from glob import glob
from hashlib import sha256
import json
import re
import sys
from pathlib import Path


def words(text):
    return re.findall("[a-z0-9]+(?:'[a-z0-9]+)*", text.lower().replace("’", "'"))


def captions(path):
    reference = []
    for block in path.read_text(encoding="utf-8-sig").split("\n\n"):
        if " --> " not in block:
            continue
        time, *lines = block.splitlines()
        if time[:12] >= "00:01:40.000":
            break
        reference.extend(words(re.sub(r"\(.*?\)", "", " ".join(lines))))
    return reference


def join(rows):
    result = []
    removed = end = 0
    for row in rows:
        tokens = words(row["text"])
        if row["start"] < end:
            # Remove only identical suffix/prefix runs at overlaps. Keep rewordings.
            for n in range(min(12, len(result), len(tokens)), 0, -1):
                if result[-n:] == tokens[:n]:
                    removed += n
                    tokens = tokens[n:]
                    break
        result.extend(tokens)
        end = row["end"]
    return result, removed


def distance(a, b):
    last = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        row = [i]
        for j, y in enumerate(b, 1):
            row.append(min(row[-1] + 1, last[j] + 1, last[j-1] + (x != y)))
        last = row
    return last[-1]


def timing(run, clip, row):
    if "words" in row:
        unit, stamps = "word", [(start, end) for _, start, end in row["words"]]
    else:
        unit, stamps = "segment", [(s["startMs"], s["endMs"]) for s in row["segments"]]
    # Keep all relative timestamps, including zero-length words, without republishing the talk.
    return [run, clip, row.get("start", 0), row.get("end", 11000), row["ms"], len(words(row["text"])),
            unit, len(stamps), sum(a == b for a, b in stamps), sha256(row["text"].encode()).hexdigest(),
            " ".join(f"{a}:{b}" for a, b in stamps)]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path)
    parser.add_argument("results", nargs="+", help="real-*.json files or glob")
    parser.add_argument("--windows", type=Path, help="write per-window CSV with timestamps and text hashes")
    args = parser.parse_args()
    ref = captions(args.reference)
    out = csv.writer(sys.stdout, lineterminator="\n")
    out.writerow(["run", "windows", "ms", "reference_words", "output_words", "overlap_words_removed",
                  "edits", "edits_per_100_ref_words", "load_ms", "jfk_ms"])
    details = []
    for filename in sorted(path for pattern in args.results for path in (glob(pattern) or [pattern])):
        data = json.loads(Path(filename).read_bytes())
        run, rows = Path(filename).stem, data["rows"]
        text, removed = join(rows)
        edits = distance(ref, text)
        load = data["prepare"]["ms"] if "prepare" in data else data["loadMs"]
        out.writerow([run, len(rows), round(sum(x["ms"] for x in rows), 2), len(ref), len(text),
                      removed, edits, round(100 * edits / len(ref), 1), load, data["jfk"]["ms"]])
        if args.windows:
            details.append(timing(run, "jfk", data["jfk"]))
            details.extend(timing(run, "ted", r) for r in rows)
    if args.windows:
        with args.windows.open("w", newline="", encoding="utf-8") as fp:
            writer = csv.writer(fp, lineterminator="\n")
            writer.writerow(["run", "clip", "start_ms", "end_ms", "ms", "raw_words", "unit", "count",
                             "zero_length", "text_sha256", "relative_intervals_ms"])
            writer.writerows(details)
