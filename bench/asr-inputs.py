"""Rebuild the two mono, 16 kHz PCM16 inputs and the TED reference in the current directory."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from subprocess import check_output
from urllib.parse import urljoin
from urllib.request import urlopen


def fetch(url):
    with urlopen(url, timeout=45) as response:
        return response.read()


def pcm(data, seconds):
    return check_output(["ffmpeg", "-v", "error", "-i", "pipe:0", "-t", str(seconds),
                         "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1"], input=data)


def inputs():
    jfk = fetch("https://raw.githubusercontent.com/ggml-org/whisper.cpp/master/samples/jfk.wav")
    ted = "https://hls.ted.com/project_masters/1253/"
    playlist = ted + "index-f8-a1.m3u8"
    lines = fetch(playlist).decode().splitlines()
    urls = [urljoin(playlist, line) for line in lines if line and not line.startswith("#")][:17]
    with ThreadPoolExecutor(4) as pool:
        audio = b"".join(pool.map(fetch, urls))
    return {"jfk.pcm": pcm(jfk, 11), "ted.pcm": pcm(audio, 100),
            "ted-en.vtt": fetch(ted + "subtitles/en/full.vtt")}


expected = {
    "jfk.pcm": "a29462b8ebd467318000e683b9117ade46230d3255ed2024e7db894abd9b38c9",
    "ted.pcm": "1d144771000800ed1c3fea9d73c142d4ae3aeab5e3da1924caaf63d81024840b",
    "ted-en.vtt": "0b695dd60038def2c85a9f644c9f006269839df7b8486f649eea49de7fbba1c9",
}

if __name__ == "__main__":
    for name, data in inputs().items():
        digest = sha256(data).hexdigest()
        if digest != expected[name]:
            raise ValueError(f"{name}: SHA-256 {digest} differs from the recorded run (FFmpeg 9.0.2)")
        Path(name).write_bytes(data)
        print(name, len(data), digest)
