"""Serve the React library and matched listening copies on this computer."""

import argparse
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import tempfile
from hashlib import sha256
from threading import Lock, Timer
from urllib.parse import quote, urlsplit
import webbrowser

import media_tools as media
from audio_analysis import analyze, parse_key
from music_library import MusicLibrary
from library_database import LibraryDatabase
from lyrics_html import clean_lyrics, MAX_DOCUMENT_BYTES
from onboarding import Scanner, available_roots
from render_jobs import RenderJobs


HERE = Path(__file__).resolve().parent
LIBRARY = HERE.parent
PORTABLE = (LIBRARY / "Catalog" / "catalog.json").is_file()
DATA = LIBRARY / "Catalog" if PORTABLE else HERE if (HERE / "catalog.json").is_file() else HERE / "Data"
CATALOG = DATA / "catalog.json"
LOCATIONS = DATA / "locations.json"
READ_LOCK = Lock()
STAGES = {"Sketch", "In progress", "Ready to mix", "Ready to release", "Released", "On hold"}
TEXT_LIMITS = {"displayName": 160, "song": 160, "release": 160, "note": 2400}
RANGE = re.compile(r"bytes=(\d*)-(\d*)")


def atomic_write(path, value):
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as stream:
        temp = Path(stream.name)
        try:
            json.dump(value, stream, ensure_ascii=False, indent=2)
            stream.write("\n")
        except BaseException:
            stream.close()
            temp.unlink(missing_ok=True)
            raise
    try:
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def validate_notes(value):
    if not isinstance(value, dict):
        raise ValueError("Expected project metadata")
    result = {}
    for field, limit in TEXT_LIMITS.items():
        string = value.get(field, "")
        if not isinstance(string, str) or len(string) > limit:
            raise ValueError(f"Invalid {field}")
        result[field] = string.strip()
    if value.get("kind", "Project") not in {"Project", "Song", "Release"}:
        raise ValueError("Invalid project type")
    if value.get("stage", "") not in STAGES | {""}:
        raise ValueError("Invalid stage")
    if type(value.get("favorite", False)) is not bool:
        raise ValueError("Invalid favorite value")
    if value.get("loopStatus", "") not in {"", "Loop only", "Full arrangement"}:
        raise ValueError("Invalid loop status")
    result.update(kind=value.get("kind", "Project"), stage=value.get("stage", ""),
                  favorite=value.get("favorite", False), loopStatus=value.get("loopStatus", ""))
    result["updatedAt"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    if "tags" in value:
        result["tags"] = validate_project_tags(value["tags"])
    return result


def validate_project_tags(values):
    if not isinstance(values, list) or len(values) > 30 or any(not isinstance(tag, str) or len(tag) > 48 for tag in values):
        raise ValueError("Use up to 30 tags, with up to 48 characters each.")
    tags = {}
    for value in values:
        tag = " ".join(value.split())
        if tag:
            tags.setdefault(tag.casefold(), tag)
    return list(tags.values())


class LibraryServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address):
        self.database = LibraryDatabase(DATA)
        self.music = MusicLibrary(DATA, self.database)
        self.renderer = RenderJobs(DATA)
        self.scanner = Scanner(DATA, DATA.parent)
        self.reload_inventory()
        self.notes = self.database.read("notes", {})
        super().__init__(address, Handler)

    def reload_inventory(self, from_scan=False):
        catalog = None if from_scan else self.database.read("catalog")
        if catalog is None:
            catalog = json.loads(CATALOG.read_bytes())
            locations = json.loads(LOCATIONS.read_bytes()) if LOCATIONS.is_file() else {}
            self.database.write(catalog=catalog, locations=locations)
        else:
            locations = self.database.read("locations", {})
        if PORTABLE and not catalog.get("onboarding") and (DATA / "archive-verification.csv").is_file():
            catalog["archiveVerified"] = True
        self.catalog_bytes = json.dumps(catalog, ensure_ascii=False).encode("utf-8")
        self.projects = {row["id"]: row for row in catalog["projects"]}
        self.locations_bytes = json.dumps(locations, ensure_ascii=False).encode("utf-8")
        self.ids = {row["id"] for row in catalog["projects"]}
        self.audio = {}
        self.sample_tracks = {}
        self.explorer_targets = {}
        for group in ("drives", "roots", "folders"):
            for item in locations.get(group, []):
                self.register_explorer(item["path"], folder=True)
        if locations.get("default"):
            self.register_explorer(locations["default"]["path"], folder=True)
        for project in catalog["projects"]:
            self.register_explorer(project["source"])
            for location in project.get("locations", []):
                self.register_explorer(location["path"])
            for path in project.get("nearbyAudio", []):
                self.register_explorer(path)
            if PORTABLE:
                self.register_explorer(str(LIBRARY / project["relative"]))
            for item in project["audio"]:
                options = self.audio.setdefault(item["id"], [])
                if PORTABLE:
                    if item.get("relative"):
                        options.append(LIBRARY / item["relative"])
                if item.get("demoFile") and Path(item["demoFile"]).name == item["demoFile"]:
                    options.append(DATA / "Demo Audio" / item["demoFile"])
                path = Path(item["source"])
                self.register_explorer(str(path))
                if path not in options:
                    options.append(path)
            candidates = []
            for value in dict.fromkeys([*(project.get("sampleMp3") or []), *project.get("nearbyAudio", [])]):
                path = Path(value)
                if not path.is_absolute() or path.suffix.lower() != ".mp3" or "\x00" in value or value.startswith("\\\\"):
                    continue
                key = "sample-" + sha256(str(path).casefold().encode()).hexdigest()[:24]
                self.sample_tracks[key] = path
                candidates.append({"id": key, "name": path.name, "source": value, "projectId": project["id"], "projectName": project["name"], "sample": True})
            self.sample_tracks[project["id"]] = candidates

    def register_explorer(self, raw, *, folder=False):
        path = Path(raw)
        if path.is_absolute():
            self.explorer_targets[str(path).casefold()] = (path, folder)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(HERE / "dist"), **kwargs)

    def log_message(self, format, *args):
        if len(args) > 1 and str(args[1]).startswith(("4", "5")):
            super().log_message(format, *args)

    def is_local(self):
        port = self.server.server_port
        return self.headers.get("Host") in {f"127.0.0.1:{port}", f"localhost:{port}"}

    def local_origin(self):
        return self.headers.get("Origin") == "http://" + self.headers.get("Host", "")

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def list_directory(self, path):
        self.send_error(404)
        return None

    def write_json(self, data, status=200, *, download=False):
        body = data if isinstance(data, bytes) else json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if download:
            self.send_header("Content-Disposition", 'attachment; filename="FL library notes.json"')
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_GET(self):
        if not self.is_local():
            self.send_error(403)
            return
        route = urlsplit(self.path).path
        if route == "/api/catalog":
            self.write_json(self.server.catalog_bytes)
        elif route == "/api/locations":
            self.write_json(self.server.locations_bytes)
        elif route == "/api/database-backup":
            try:
                body = self.server.database.backup()
            except (OSError, sqlite3.Error):
                self.write_json({"error": "The database backup could not be created."}, 500)
                return
            self.send_response(200)
            self.send_header("Content-Type", "application/vnd.sqlite3")
            self.send_header("Content-Disposition", 'attachment; filename="fl-library.sqlite3"')
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
        elif route == "/api/lyrics-index":
            self.write_json([key for key in self.server.database.lyric_projects() if key in self.server.ids])
        elif route.startswith("/api/embedded-lyrics/"):
            audio_id = route.removeprefix("/api/embedded-lyrics/")
            try:
                path = self.audio_path(audio_id)
                lyrics = media.embedded_lyrics(media.read_tags(path)) if path else ""
                self.write_json({"text": lyrics})
            except (ValueError, OSError) as error:
                self.write_json({"error": str(error)}, 400)
        elif route.startswith("/api/lyrics/"):
            project_id = route.removeprefix("/api/lyrics/")
            if project_id not in self.server.ids:
                self.send_error(404)
            else:
                self.write_json(self.server.database.lyrics(project_id))
        elif route == "/api/scan":
            self.write_json(self.server.scanner.status)
        elif route == "/api/scan-roots":
            self.write_json([str(root) for root in available_roots()])
        elif route == "/api/music":
            state = self.server.music.read()
            tracks = {}
            for key in [*self.server.audio, *(row["id"] for row in state["renders"].values() if row.get("id"))]:
                try:
                    tracks[key] = self.music_metadata(key, state)
                except (ValueError, OSError):
                    continue
            self.write_json({**state, "tracks": tracks})
        elif route.startswith("/api/samples/"):
            project_id = route.removeprefix("/api/samples/")
            self.write_json([item for item in self.server.sample_tracks.get(project_id, [])
                             if self.server.sample_tracks[item["id"]].is_file()][:60] if project_id in self.server.projects else [])
        elif route.startswith("/api/render/"):
            project_id = route.removeprefix("/api/render/")
            self.write_json(self.server.renderer.status.get(project_id, {"state": "idle"}))
        elif route == "/api/inventory-workbook":
            book = DATA / "FL Studio inventory.xlsx"
            if book.is_file():
                self.send_media(book.read_bytes(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            else:
                self.send_error(404)
        elif route in {"/api/manifest", "/api/archive-verification"}:
            filename = "copy-plan.csv" if route == "/api/manifest" else "archive-verification.csv"
            manifest = DATA / filename
            if not manifest.is_file():
                self.send_error(404)
                return
            body = manifest.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "text/csv; charset=utf-8")
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
        elif route == "/api/notes":
            with READ_LOCK:
                self.write_json(self.server.notes, download=urlsplit(self.path).query == "download")
        elif route.startswith("/api/media/"):
            self.read_media(route.removeprefix("/api/media/"))
        elif route.startswith("/api/audio/"):
            self.stream_audio(route.removeprefix("/api/audio/"))
        elif route.startswith("/api/"):
            self.send_error(404)
        elif self.command == "HEAD":
            super().do_HEAD()
        else:
            super().do_GET()

    do_HEAD = do_GET

    def audio_path(self, audio_id, state=None):
        state = state if state is not None else self.server.music.read()
        managed = state["tracks"].get(audio_id, {}).get("managed")
        if managed and managed == Path(managed).name and (path := DATA / "Tagged MP3s" / managed).is_file():
            return path
        for path in self.server.audio.get(audio_id, ()):
            if path.is_file():
                return path
        if audio_id.startswith("sample-"):
            sample = self.server.sample_tracks.get(audio_id)
            return sample if sample and sample.is_file() else None
        for project_id, item in state["renders"].items():
            if item.get("id") == audio_id and item.get("filename") == Path(item["filename"]).name:
                path = DATA / "Renders" / project_id / item["filename"]
                return path if path.is_file() else None
        return None

    def music_metadata(self, audio_id, state=None):
        state = state if state is not None else self.server.music.read()
        path = self.audio_path(audio_id, state)
        result = self.server.music.metadata(audio_id, path, state["tracks"].get(audio_id, {}))
        return {**result, "tonal": parse_key(result["tags"].get("initialKey"))}

    def send_media(self, contents, content_type):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(contents)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(contents)

    def send_tagged_download(self, path):
        with path.open("rb") as stream:
            self.send_response(200)
            self.send_header("Content-Type", "audio/mpeg")
            self.send_header("Content-Length", str(os.fstat(stream.fileno()).st_size))
            self.send_header("Content-Disposition", "attachment; filename*=UTF-8''" + quote(path.name, safe=""))
            self.end_headers()
            if self.command != "HEAD":
                shutil.copyfileobj(stream, self.wfile)

    def read_media(self, route):
        kind, _, key = route.partition("/")
        try:
            if route == "styles":
                self.write_json(media.style_catalog())
                return
            if kind == "style-preview" and key in media.STYLES:
                self.send_media(media.style_preview(key), "image/jpeg")
                return
            if kind == "copy":
                path = media.tagged_file(DATA, key)
                if path is not None:
                    self.send_tagged_download(path)
                    return
            elif kind == "cover" and media.COVER_ID.fullmatch(key):
                path = DATA / "Artwork Drafts" / (key + ".jpg")
                if path.is_file():
                    self.send_media(path.read_bytes(), "image/jpeg")
                    return
            elif kind in {"info", "original-cover"} and (path := self.audio_path(key)):
                tags = media.read_tags(path)
                picture = media.front_cover(tags)
                if kind == "info":
                    self.write_json(self.music_metadata(key))
                    return
                if picture:
                    self.send_media(media.normalize_image(picture.data), "image/jpeg")
                    return
            self.write_json({"error": "This MP3 or cover is unavailable."}, 404)
        except media.MediaUnavailable as error:
            self.write_json({"error": str(error)}, 503)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        except (OSError, ValueError):
            self.write_json({"error": "This MP3 or cover could not be read."}, 422)

    def do_POST(self):
        if not self.is_local() or not self.local_origin():
            self.send_error(403)
            return
        if self.path == "/api/explorer" and self.headers.get_content_type() == "application/json":
            self.show_in_explorer()
            return
        if self.path in {"/api/music", "/api/render", "/api/scan"} and self.headers.get_content_type() == "application/json":
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size < 16384:
                    raise ValueError("Invalid request size.")
                body = json.loads(self.rfile.read(size))
                if not isinstance(body, dict):
                    raise ValueError("Expected library data.")
                if self.path == "/api/music":
                    self.write_json(self.server.music.edit(body, lambda key: self.audio_path(key) is not None))
                elif self.path == "/api/scan":
                    self.write_json(self.server.scanner.start(body.get("roots", []), body.get("archives") is True,
                                                             lambda: self.server.reload_inventory(from_scan=True)), 202)
                else:
                    project = self.server.projects.get(body.get("id", ""))
                    if not project:
                        raise ValueError("Choose a project from the library.")
                    if PORTABLE and not Path(project["source"]).is_file():
                        project = {**project, "source": str(LIBRARY / project["relative"])}
                    self.write_json(self.server.renderer.start(project, self.server.music), 202)
            except (ValueError, OSError, TypeError, sqlite3.Error) as error:
                self.write_json({"error": str(error)}, 400)
            return
        if not self.path.startswith("/api/media/") or self.headers.get_content_type() != "application/json":
            self.send_error(404)
            return
        action, _, audio_id = self.path.removeprefix("/api/media/").partition("/")
        try:
            size = int(self.headers.get("Content-Length", "0"))
            ceiling = 14 * 1024 * 1024 if action == "import-cover" else 32 * 1024
            if not 0 < size <= ceiling:
                raise ValueError("This request exceeds the size limit or is empty.")
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload, dict):
                raise ValueError("Invalid media request.")
            if action == "import-cover":
                result = media.import_cover(DATA, payload)
            elif action == "generate-cover":
                result = media.generate_cover(DATA, payload)
            elif action == "create-template":
                result = media.create_template(DATA, payload)
            elif action == "suggest-tags":
                result = media.suggest_tags(payload)
            elif action == "analyze":
                audio = self.audio_path(audio_id)
                if audio is None:
                    raise ValueError("Choose a playable MP3 first.")
                self.server.music.save_analysis(audio_id, analyze(audio))
                result = self.music_metadata(audio_id)
            elif action == "tag":
                source = self.audio_path(audio_id)
                if source is None:
                    self.write_json({"error": "The source MP3 is unavailable."}, 404)
                    return
                result = media.make_tagged_copy(DATA, source, payload)
                self.server.music.activate(audio_id, result["name"])
                result["info"] = self.music_metadata(audio_id)
            else:
                self.send_error(404)
                return
            self.write_json(result, 201 if action == "tag" else 200)
        except media.MediaUnavailable as error:
            self.write_json({"error": str(error)}, 503)
        except (ValueError, UnicodeError) as error:
            self.write_json({"error": str(error)}, 400)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        except OSError:
            self.write_json({"error": "The media operation couldn’t be completed."}, 500)

    def show_in_explorer(self):
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 32768:
                raise ValueError
            body = json.loads(self.rfile.read(size))
            raw = body.get("path") if isinstance(body, dict) else None
            if not isinstance(raw, str) or "\x00" in raw:
                raise ValueError
        except (ValueError, UnicodeError):
            self.write_json({"error": "Choose a location from the library."}, 400)
            return
        target = self.server.explorer_targets.get(str(Path(raw)).casefold())
        if target is None:
            self.write_json({"error": "This path is outside the inventoried locations."}, 404)
            return
        path, folder = target
        if os.name != "nt":
            self.write_json({"error": "Explorer is available in the Windows preview."}, 503)
            return
        try:
            available = path.is_dir() if folder else path.is_file()
            if not available:
                self.write_json({"error": "This location is unavailable. Check whether the drive is connected."}, 404)
                return
            explorer = Path(os.environ["WINDIR"]) / "explorer.exe"
            if folder:
                subprocess.Popen([str(explorer), str(path)])
            else:
                subprocess.Popen(f'"{explorer}" /select,"{path}"', executable=str(explorer))
            self.write_json({"opened": True})
        except OSError:
            self.write_json({"error": "Windows could not open this location."}, 500)

    def do_PUT(self):
        if not self.is_local() or not self.local_origin():
            self.send_error(403)
            return
        if self.headers.get_content_type() != "application/json":
            self.send_error(404)
            return
        if self.path.startswith("/api/lyrics/"):
            self.write_lyrics(self.path.removeprefix("/api/lyrics/"))
            return
        if self.path != "/api/notes":
            self.send_error(404)
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 1024 * 1024:
                raise ValueError("The update is empty or too large")
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload, dict) or not payload:
                raise ValueError("No valid projects were selected")
            if not payload.keys() <= self.server.ids:
                raise ValueError("A project is missing from this catalog")
            with READ_LOCK:
                changes = {}
                for key, value in payload.items():
                    current = self.server.notes.get(key, {})
                    if isinstance(value, dict) and value.keys() == {"tags"}:
                        changes[key] = {**current, "tags": validate_project_tags(value["tags"])}
                    else:
                        changes[key] = {**current, **validate_notes(value)}
                updated = {**self.server.notes, **changes}
                self.server.database.write(notes=updated)
                self.server.notes = updated
            self.write_json(changes)
        except (ValueError, UnicodeError) as error:
            self.write_json({"error": str(error)}, 400)
        except (OSError, sqlite3.Error):
            self.write_json({"error": "The library notes could not be saved."}, 500)

    def write_lyrics(self, project_id):
        if project_id not in self.server.ids:
            self.send_error(404)
            return
        try:
            max_reference_chars = 12000
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= MAX_DOCUMENT_BYTES + max_reference_chars * 6 + 2048:
                raise ValueError("Keep each lyrics document under 8 MB.")
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload, dict):
                raise ValueError("Enter a lyrics document.")
            html = clean_lyrics(payload.get("html"))
            preview = payload.get("preview") is True
            author = payload["author"] if "author" in payload else "" if preview else self.server.database.lyrics(project_id)["author"]
            if not isinstance(author, str) or len(author) > 160:
                raise ValueError("Use up to 160 characters for the author.")
            author = author.strip()
            references = payload.get("references")
            if "references" in payload and (not isinstance(references, str) or len(references) > max_reference_chars):
                raise ValueError("Keep lyric references under 12,000 characters.")
            if preview:
                self.write_json({"html": html, "author": author})
                return
            self.server.database.save_lyrics(project_id, html, author, references)
            self.write_json(self.server.database.lyrics(project_id))
        except (ValueError, UnicodeError) as error:
            self.write_json({"error": str(error)}, 400)
        except (OSError, sqlite3.Error):
            self.write_json({"error": "The lyrics could not be saved."}, 500)

    def stream_audio(self, audio_id):
        try:
            path = self.audio_path(audio_id)
            if path is None:
                raise FileNotFoundError
            stream = path.open("rb")
        except OSError:
            self.send_error(404, "MP3 unavailable")
            return
        with stream:
            size = os.fstat(stream.fileno()).st_size
            start, end = 0, size - 1
            requested = self.headers.get("Range")
            if requested:
                match = RANGE.fullmatch(requested)
                if match and match[1]:
                    start = int(match[1])
                    if match[2]:
                        end = min(end, int(match[2]))
                elif match and match[2]:
                    start = max(size - int(match[2]), 0)
                else:
                    start = size
                if start > end or start >= size:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
            remaining = max(0, end - start + 1)
            self.send_response(206 if requested else 200)
            self.send_header("Content-Type", "audio/mpeg")
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(remaining))
            if requested:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.end_headers()
            if self.command == "HEAD":
                return
            stream.seek(start)
            try:
                while remaining:
                    chunk = stream.read(min(remaining, 128 * 1024))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass


def main():
    global DATA, CATALOG, LOCATIONS, PORTABLE
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=17485)
    parser.add_argument("--open", action="store_true", help="Open the browser after launch")
    parser.add_argument("--data-dir", type=Path, help="Use a separate local catalog directory")
    args = parser.parse_args()
    if args.data_dir:
        DATA = args.data_dir.resolve()
        CATALOG = DATA / "catalog.json"
        LOCATIONS = DATA / "locations.json"
        PORTABLE = False
    DATA.mkdir(parents=True, exist_ok=True)
    if not CATALOG.is_file():
        atomic_write(CATALOG, {"target": str(DATA.parent), "projects": [], "onboarding": True,
                               "metrics": dict.fromkeys(("projects", "withAudio", "audioCopies", "noPlaylist", "flpBytes", "audioBytes", "copyBytes"), 0)})
    with LibraryServer(("127.0.0.1", args.port)) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"FL Library is available at {url}", flush=True)
        if args.open:
            Timer(0.3, lambda: webbrowser.open(url)).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
