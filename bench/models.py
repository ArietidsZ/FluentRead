"""Fetch only the pinned files for the requested Whisper model(s). Python 3.11+."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
from shutil import copyfileobj
import sys
from urllib.request import urlopen

revisions = {
    "tiny": ("ff4177021cc41f7db950912b73ea4fdf7d01d8e7", "d90ca5fe260221311c53c58e660288d3deb8d356"),
    "base": ("27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c", "ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66"),
    "small": ("36050c46d777d46dc4b5f43f6d90574fc38f8732", "536b0662742c02347bc0e980a01041f333bce120"),
}


def fetch(job):
    repo, commit, folder, entry = job
    name = entry["rfilename"]
    dest = Path(folder) / name
    dest.parent.mkdir(exist_ok=True, parents=True)
    if not dest.exists():
        with urlopen(f"https://huggingface.co/{repo}/resolve/{commit}/{name}", timeout=100) as src:
            with dest.with_suffix(".part").open("wb") as fp:
                copyfileobj(src, fp)
        dest.with_suffix(".part").replace(dest)
    size = dest.stat().st_size
    assert size == entry["size"], dest
    if "lfs" in entry:
        with dest.open("rb") as fp:
            assert hashlib.file_digest(fp, "sha256").hexdigest() == entry["lfs"]["sha256"], dest
    else:
        assert hashlib.sha1(f"blob {size}\0".encode() + dest.read_bytes()).hexdigest() == entry["blobId"], dest
    print(dest, size, "OK", flush=True)


def files(repo, rev, folder, names):
    with urlopen(f"https://huggingface.co/api/models/{repo}/revision/{rev}?blobs=true", timeout=25) as response:
        manifest = json.load(response)
    assert manifest["sha"] == rev
    entries = {x["rfilename"]: x for x in manifest["siblings"]}
    return [(repo, rev, folder, entries[name]) for name in names]


tasks = []
for size in sys.argv[1:]:
    onnx, ct = revisions[size]
    encoder = "encoder_model.onnx" if size == "small" else "encoder_model_q4.onnx"
    tasks += files("onnx-community/whisper-" + size, onnx, "whisper" if size == "tiny" else "whisper-" + size,
                   ["config.json", "tokenizer.json", "tokenizer_config.json", "generation_config.json",
                    "preprocessor_config.json", "onnx/" + encoder, "onnx/decoder_model_merged_q4.onnx"])
    tasks += files("Systran/faster-whisper-" + size, ct, "ct-" + size,
                   ["config.json", "model.bin", "tokenizer.json", "vocabulary.txt"])
with ThreadPoolExecutor(4) as workers:
    list(workers.map(fetch, tasks))
