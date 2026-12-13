"""Reduce hy-page.cjs traces to timings only. CPU is browser process time, not wall time."""
import csv
import json
from pathlib import Path
import sys


def summarize(path):
    data = json.loads(path.read_bytes())
    row, = data["rows"]
    trace = row["trace"]
    visible = row["visible"]
    action = row.get("action", {})
    work = {phase["phase"]: phase for phase in row["work"]}
    scroll = action.get("backAt", action.get("at", 0))
    arrivals = [t["at"] - scroll for t in trace if t["at"] >= scroll and 0 <= t["y"] < 900]
    result = {
        "run": path.stem.removeprefix("hy-"), "cold_ms": data["cold"]["ms"],
        "requests": sum(item["at"] >= 0 for item in row["inputs"]),
        "rendered": len(trace), "final_view": len(visible),
        "translated_in_view": sum(item["translated"] for item in visible),
        "first_ms": trace[0]["at"], "fifth_ms": trace[4]["at"] if len(trace) > 4 else None,
        "last_ms": trace[-1]["at"], "action_end_ms": scroll or None,
        "next_visible_ms": min(arrivals, default=None) if scroll else None,
        "new_while_hidden": action["hidden"] - action["settled"] if "hidden" in action else None,
    }
    for name in ("idle", "settling", "hidden", "reading", "tail"):
        phase = work.get(name)
        result[name + "_ms"] = phase["ms"] if phase else None
        result[name + "_cpu_ms"] = phase["cpuMs"] if phase else None
        result[name + "_gpu_3d_ms"] = phase["gpuMs"].get("0_engtype_3D", 0) if phase and sys.platform == "win32" else None
    return result


if __name__ == "__main__":
    rows = [summarize(Path(name)) for name in sys.argv[1:]]
    output = csv.DictWriter(sys.stdout, fieldnames=rows[0].keys(), lineterminator="\n")
    output.writeheader()
    output.writerows(rows)
