"""Persist managed listening copies, play history and playlists on the local disk."""

from datetime import datetime, timezone
from pathlib import Path
import json
import os
import tempfile
from threading import RLock
from uuid import uuid4

import media_tools as media


class MusicLibrary:
    def __init__(self, directory):
        self.directory = directory
        self.filename = directory / "music-library.json"
        self.lock = RLock()
        self.cache = {}

    def read(self):
        with self.lock:
            defaults = {"likes": [], "history": [], "playlists": [], "tracks": {}, "renders": {}}
            if self.filename.is_file():
                defaults.update(json.loads(self.filename.read_bytes()))
            return defaults

    def write(self, state):
        with self.lock:
            with tempfile.NamedTemporaryFile(dir=self.directory, delete=False) as stream:
                temporary = Path(stream.name)
            try:
                temporary.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
                os.replace(temporary, self.filename)
            finally:
                temporary.unlink(missing_ok=True)

    def metadata(self, audio_id, path, saved):
        if not path:
            return {"tags": {}, "cover": False, **saved}
        with self.lock:
            stat = path.stat()
            revision = f"{stat.st_size}-{stat.st_mtime_ns}"
            entry = self.cache.get(audio_id)
            if not entry or entry["revision"] != revision:
                tags = media.read_tags(path)
                entry = {"tags": media.describe(tags), "cover": bool(media.front_cover(tags)), "revision": revision}
                self.cache[audio_id] = entry
            return {**entry, **saved}

    def activate(self, audio_id, filename):
        with self.lock:
            state = self.read()
            state["tracks"].setdefault(audio_id, {})["managed"] = filename
            self.write(state)

    def save_analysis(self, audio_id, analysis):
        with self.lock:
            state = self.read()
            state["tracks"].setdefault(audio_id, {})["analysis"] = analysis
            self.write(state)

    def edit(self, body, valid_track):
        task = body.get("action")
        with self.lock:
            state = self.read()
            if task == "create":
                name = str(body.get("name", "")).strip()[:100]
                if not name:
                    raise ValueError("Enter a playlist name.")
                if any(playlist["name"].casefold() == name.casefold() for playlist in state["playlists"]):
                    raise ValueError("A playlist already uses that name.")
                state["playlists"].append({"id": uuid4().hex[:16], "name": name, "tracks": []})
            elif task in {"rename", "remove-playlist"}:
                playlist = next((row for row in state["playlists"] if row["id"] == body.get("playlist")), None)
                if playlist is None:
                    raise ValueError("Choose a playlist.")
                if task == "remove-playlist":
                    state["playlists"].remove(playlist)
                else:
                    name = str(body.get("name", "")).strip()[:100]
                    if not name or any(row is not playlist and row["name"].casefold() == name.casefold() for row in state["playlists"]):
                        raise ValueError("Enter a unique playlist name.")
                    playlist["name"] = name
            elif task == "clear-history":
                state["history"] = []
            else:
                audio_id = body.get("id")
                if not isinstance(audio_id, str) or not valid_track(audio_id):
                    raise ValueError("Choose a track in the library.")
                if task == "like":
                    if body.get("value") is True and audio_id not in state["likes"]:
                        state["likes"].append(audio_id)
                    elif body.get("value") is False and audio_id in state["likes"]:
                        state["likes"].remove(audio_id)
                elif task == "listen":
                    state["history"] = [{"id": audio_id, "played": datetime.now(timezone.utc).isoformat(timespec="seconds")},
                                        *state["history"][:999]]
                elif task in {"add", "remove"}:
                    playlist = next((row for row in state["playlists"] if row["id"] == body.get("playlist")), None)
                    if playlist is None:
                        raise ValueError("Choose a playlist.")
                    if task == "add" and audio_id not in playlist["tracks"]:
                        playlist["tracks"].append(audio_id)
                    elif task == "remove" and audio_id in playlist["tracks"]:
                        playlist["tracks"].remove(audio_id)
                else:
                    raise ValueError("Unknown library operation.")
            self.write(state)
            return {key: state[key] for key in ("likes", "history", "playlists")}
