"""Analyze a local MP3 excerpt and format harmonic-mixing keys."""

import re
import shutil
import subprocess

MAJOR = (8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1)
MINOR = (5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10)
NOTES = ("C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B")
NOTES_VALUES = {"c": 0, "d": 2, "e": 4, "f": 5, "g": 7, "a": 9, "b": 11}
MAJOR_PROFILE = (6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88)
MINOR_PROFILE = (6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17)


def format_key(index, minor):
    number = (MINOR if minor else MAJOR)[index]
    open_number = (number + 4) % 12 + 1
    return {"key": f"{NOTES[index]} {'Minor' if minor else 'Major'}",
            "camelot": f"{number}{'A' if minor else 'B'}", "openKey": f"{open_number}{'m' if minor else 'd'}"}


def parse_key(text):
    value = (text or "").strip().lower().replace("♯", "#").replace("♭", "b")
    if match := re.fullmatch(r"(1[012]|[1-9])\s*([abmd])", value):
        number, form = int(match[1]), match[2]
        minor = form in "am"
        if form in "md":
            number = (number + 6) % 12 + 1
        return format_key((MINOR if minor else MAJOR).index(number), minor)
    if match := re.fullmatch(r"([a-g])([#b]?)\s*(minor|major|min|maj|m)?", value):
        note, accidental, mode = match.groups()
        return format_key((NOTES_VALUES[note] + {"": 0, "#": 1, "b": -1}[accidental]) % 12, mode in {"m", "min", "minor"})
    return {}


def analyze(path):
    try:
        import numpy as np
    except ImportError as reason:
        raise ValueError("Install NumPy to scan tempo and key.") from reason
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise ValueError("FFmpeg is needed for MP3 analysis.")
    rate = 16000
    try:
        process = subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-i", str(path), "-t", "90",
                                  "-vn", "-ac", "1", "-ar", str(rate), "-f", "f32le", "pipe:1"],
                                 capture_output=True, timeout=45, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except subprocess.TimeoutExpired as reason:
        raise ValueError("FFmpeg could not decode the MP3 in time.") from reason
    signal = np.frombuffer(process.stdout, dtype="<f4").copy()
    if process.returncode or len(signal) < rate * 2 or np.max(np.abs(signal)) < 0.0003:
        raise ValueError("This MP3 has too little usable audio for analysis.")
    width, hop = 4096, 256
    samples = np.lib.stride_tricks.sliding_window_view(signal, width)[::hop]
    window = np.hanning(width).astype(np.float32)
    spectra = np.concatenate([np.abs(np.fft.rfft(samples[start:start+256] * window)).astype(np.float32)
                              for start in range(0, len(samples), 256)])
    logarithms = np.log1p(spectra[:, 8:1400])
    onsets = np.maximum(np.diff(logarithms, axis=0), 0).mean(axis=1)
    bpm = None
    if len(onsets) > 120 and onsets.std() > 0.0003:
        centered = onsets - onsets.mean()
        fft_size = 1 << (2 * len(centered) - 1).bit_length()
        periodicity = np.fft.irfft(np.abs(np.fft.rfft(centered, n=fft_size)) ** 2, n=fft_size)
        winner = max(range(19, 68), key=lambda lag: float(periodicity[lag]) * (1 - abs(lag - 32) / 130))
        if periodicity[winner] > max(1e-9, periodicity[0] * 0.04):
            bpm = round(60 * rate / hop / winner)
    lo, hi = 17, 600
    amplitudes = spectra[:, lo:hi]
    pitches = (amplitudes > spectra[:, lo-1:hi-1]) & (amplitudes >= spectra[:, lo+1:hi+1])
    weights = (amplitudes * pitches).sum(axis=0)
    classes = np.rint(69 + 12 * np.log2(np.arange(lo, hi) * rate / width / 440)).astype(int) % 12
    chroma = np.bincount(classes, weights, minlength=12)
    if chroma.sum():
        chroma /= chroma.sum()
    result = {"bpm": bpm, "analyzedSeconds": round(len(signal) / rate, 1)}
    if float(np.std(chroma)) > 0.005:
        candidates = sorted(((float(np.corrcoef(chroma, np.roll(profile, root))[0, 1]), root, minor)
                            for minor, profile in ((False, MAJOR_PROFILE), (True, MINOR_PROFILE)) for root in range(12)), reverse=True)
        score, root, minor = candidates[0]
        if score >= 0.35:
            result.update(format_key(root, minor), keyConfidence=round(max(0, score - candidates[1][0]), 2))
    return result
