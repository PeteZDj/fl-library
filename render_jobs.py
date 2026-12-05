"""Render a single arranged project with the user's installed FL Studio."""

from pathlib import Path
from threading import Lock, Thread
from uuid import uuid4
import os
import re
import subprocess
import tempfile


def installed_engine():
    candidates = set()
    for name in ("ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"):
        if root := os.environ.get(name):
            candidates.update((Path(root) / "Image-Line").glob("FL Studio*"))
    for folder in sorted(candidates, key=lambda p: tuple(map(int, re.findall(r"\d+", p.name))), reverse=True):
        for executable in ("FL64.exe", "FL.exe"):
            if (path := folder / executable).is_file():
                return path
    raise ValueError("FL Studio was not found in Program Files.")


class RenderJobs:
    def __init__(self, directory):
        self.directory = directory
        self.lock = Lock()
        self.status = {}

    def start(self, project, music):
        key = project["id"]
        if project["playlist"] in {"No Playlist clips", "Unknown", "Clips in another arrangement", "Playlist data present"}:
            raise ValueError("Open this save in FL Studio and export the pattern or arrangement you want to hear.")
        source = Path(project["source"])
        if source.suffix.lower() != ".flp" or not source.is_file():
            raise ValueError("The source FLP is unavailable. Connect its drive first.")
        engine = installed_engine()
        with self.lock:
            if any(value["state"] == "running" for value in self.status.values()):
                raise ValueError("One FL Studio render is already running.")
            entry = {"state": "running"}
            self.status[key] = entry
            Thread(target=self.render, args=(key, source, engine, music), daemon=True).start()
        return entry

    def render(self, key, source, engine, music):
        from mutagen import MutagenError
        from mutagen.mp3 import MP3

        try:
            folder = self.directory / "Renders" / key
            folder.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(dir=folder, prefix="render-") as staging:
                subprocess.run([str(engine), "/R", "/Emp3", f"/O{staging}", str(source)], cwd=engine.parent,
                               check=True, timeout=600)
                files = list(Path(staging).glob("*.mp3"))
                if len(files) != 1:
                    raise ValueError("FL Studio did not produce a single MP3. Check the project’s plugins and samples.")
                duration = MP3(files[0]).info.length
                if duration < 0.25:
                    raise ValueError("FL Studio produced an empty or very short render.")
                filename = f"{source.stem[:80]}-{uuid4().hex[:8]}.mp3"
                files[0].replace(folder / filename)
            with music.lock:
                state = music.read()
                state["renders"][key] = {"id": f"render-{key[:24]}", "name": filename, "filename": filename, "seconds": duration}
                music.write(state)
            self.status[key] = {"state": "complete"}
        except (OSError, ValueError, MutagenError, subprocess.SubprocessError) as error:
            self.status[key] = {"state": "failed", "error": str(error)}
