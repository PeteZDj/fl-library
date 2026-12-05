"""Inventory reachable FL Studio projects and write a local Excel workbook."""

from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import ctypes
from hashlib import sha256
import json
import os
from pathlib import Path
import re
from threading import Lock, Thread
from zipfile import BadZipFile, ZipFile

from catalog_locations import summarize
from flp_format import project_metadata

SUFFIX = re.compile(r"\.flp(?:~|\.(?:bak|backup|old))?$", re.I)
BACKUPS = {"backup", "backups", "autosave", "autosaves", "auto backup", "auto backups"}
SKIP = {"system volume information", "$recycle.bin", "node_modules", ".git", ".venv"}
LIMIT = 128 * 1024 * 1024


def available_roots():
    if os.name == "nt":
        return [Path(root) for root in os.listdrives() if ctypes.windll.kernel32.GetDriveTypeW(root) in (2, 3, 4)]
    return [Path.home()]


def label(epoch):
    return datetime.fromtimestamp(epoch).strftime("%Y-%m-%d %H:%M:%S") if epoch else ""


def audio_length(path):
    from mutagen.mp3 import MP3
    try:
        return round(MP3(path).info.length, 3)
    except (OSError, ValueError):
        return None


def read_entry(path, member="", contents=None):
    from mutagen import MutagenError
    stat = path.stat()
    file = Path(member).name if member else path.name
    name = SUFFIX.sub("", file)
    words = {part.casefold() for part in (*path.parts, *Path(member).parts)}
    role = "ZIP member" if member else "Loose file"
    if words & BACKUPS or re.search(r"\b(?:autosa?v(?:e|ed)|overwritten|backup)\b", name, re.I):
        role = "Autosave or backup"
    kind = "Template" if words & {"template", "templates"} else "Demo" if words & {"demo", "demos", "demo songs"} else "Project"
    revision = re.search(r"(?i)(?:^|[ _-])(?:v|rev|take|mix)[ _-]*(\d+[a-z]?)\b", name)
    identifier = sha256(contents).hexdigest()
    version, title, playlist, _, clips, notes, detail = project_metadata(contents)
    sample_paths = []
    if contents[:4] == b"FLhd" and version:
        try:
            from flp_format import event_stream
            encoding = "utf-16le" if tuple(map(int, version.split(".")[:2])) >= (11, 5) else "cp1252"
            for tag, payload in event_stream(memoryview(contents)):
                if tag == 196:
                    sample = bytes(payload).decode(encoding, "replace").strip("\0 \t\r\n")
                    if sample.lower().endswith(".mp3") and "\0" not in sample:
                        sample_paths.append(sample)
        except ValueError:
            pass
    audio = []
    if not member:
        mp3 = path.with_suffix(".mp3")
        if mp3.is_file():
            try:
                audio_stat = mp3.stat()
                digest = sha256(str(mp3).casefold().encode()).hexdigest()[:24]
                audio = [{"id": digest, "name": mp3.name, "source": str(mp3), "relative": "",
                          "seconds": audio_length(mp3), "bytes": audio_stat.st_size, "match": "Same-name MP3"}]
            except (OSError, MutagenError):
                pass
    return {"id": identifier, "name": name, "file": file, "source": str(path), "drive": path.drive,
            "created": label(getattr(stat, "st_birthtime", stat.st_ctime)), "modified": label(stat.st_mtime), "bytes": len(contents),
            "title": title, "version": version, "playlist": playlist, "clips": clips, "notesPresent": notes,
            "detail": detail, "revision": revision.group() if revision else "", "revisionBasis": "Filename" if revision else "",
            "saveType": kind if kind != "Project" else role if "backup" in role else "Regular", "relative": "",
            "sampleMp3": list(dict.fromkeys(sample_paths)), "audio": audio, "nearbyAudioCount": 0, "nearbyAudio": [],
            "related": [], "locations": [{"path": str(path), "member": member, "role": role, "drive": path.drive,
                                               "modified": label(stat.st_mtime), "source": True}]}


def scan_root(root, archives):
    coverage = Counter()
    projects = []
    pending = [root]
    while pending:
        folder = pending.pop()
        try:
            with os.scandir(folder) as entries:
                neighbors = []
                local = []
                for entry in entries:
                    try:
                        path = Path(entry.path)
                        if entry.is_symlink() or (os.name == "nt" and path.is_junction()):
                            continue
                        if entry.is_dir(follow_symlinks=False) and entry.name.casefold() not in SKIP:
                            pending.append(path)
                        elif entry.name.casefold().endswith(".mp3"):
                            neighbors.append(entry.path)
                        elif SUFFIX.search(entry.name):
                            stat = entry.stat()
                            if stat.st_size > LIMIT or getattr(stat, "st_file_attributes", 0) & (0x00400000 | 0x00001000):
                                coverage["Large or offline projects skipped"] += 1
                                continue
                            contents = path.read_bytes()
                            if contents:
                                local.append(read_entry(path, contents=contents))
                        elif archives and entry.name.lower().endswith(".zip"):
                            with ZipFile(path) as archive:
                                for member in archive.infolist():
                                    if SUFFIX.search(member.filename) and 0 < member.file_size <= LIMIT:
                                        projects.append(read_entry(path, member.filename, archive.read(member)))
                    except (OSError, BadZipFile, RuntimeError, ValueError, NotImplementedError):
                        coverage["Files unavailable"] += 1
                for project in local:
                    others = sorted(set(neighbors) - {item["source"] for item in project["audio"]}, key=str.casefold)
                    project["nearbyAudioCount"] = len(others)
                    project["nearbyAudio"] = others[:40]
                projects.extend(local)
        except OSError:
            coverage["Folders unavailable"] += 1
    return projects, coverage


def workbook(path, projects, roots, coverage):
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    book = Workbook()
    glance = book.active
    glance.title = "Overview"
    library = book.create_sheet("Projects")
    paths = book.create_sheet("Locations")
    glance.append(["Inventory metric", "Result"])
    glance.append(["Distinct saves", len(projects)])
    glance.append(["Saves with matching MP3", sum(bool(p["audio"]) for p in projects)])
    for name, number in coverage.items():
        glance.append([name, number])
    for root in roots:
        glance.append(["Scanned root", str(root)])
    library.append(["Project", "Filename", "FL Studio build", "Type", "Revision", "Created", "Modified", "FLP bytes", "Playlist", "MP3 seconds", "Source", "SHA-256"])
    paths.append(["Project", "Location", "ZIP member", "Role", "Drive", "SHA-256"])
    for project in projects:
        library.append([project["name"], project["file"], project["version"], project["saveType"], project["revision"], project["created"],
                        project["modified"], project["bytes"], project["playlist"], project["audio"][0]["seconds"] if project["audio"] else None,
                        project["source"], project["id"]])
        for location in project["locations"]:
            paths.append([project["name"], location["path"], location["member"], location["role"], location["drive"], project["id"]])
    for tab in book:
        tab.freeze_panes = "B2"
        tab.auto_filter.ref = tab.dimensions
        for cell in tab[1]:
            cell.font = Font(name="Aptos", color="FFFFFF", bold=True)
            cell.fill = PatternFill("solid", fgColor="26364C")
        for row in tab.iter_rows(min_row=2):
            for cell in row:
                if isinstance(cell.value, str):
                    cell.data_type = "s"
                cell.font = Font(name="Aptos", color="253344", size=10)
        for index in range(1, tab.max_column + 1):
            tab.column_dimensions[get_column_letter(index)].width = 48 if index in {2, 11, 12} else 25
    book.save(path)


class Scanner:
    def __init__(self, directory, target):
        self.directory = directory
        self.target = target
        self.lock = Lock()
        self.status = {"state": "idle"}

    def start(self, selections, include_zip, on_complete):
        if not isinstance(selections, list) or any(not isinstance(path, str) or "\0" in path for path in selections):
            raise ValueError("Choose accessible folders or scan the available drives.")
        choices = [Path(path) for path in selections] if selections else available_roots()
        roots = list(dict.fromkeys(path.resolve() for path in choices if path.is_absolute() and path.is_dir()))
        if not roots:
            raise ValueError("No accessible folders were found.")
        with self.lock:
            if self.status["state"] == "scanning":
                raise ValueError("A scan is already running.")
            self.status = {"state": "scanning", "roots": len(roots), "completed": 0}
            Thread(target=self.run, args=(roots, include_zip, on_complete), daemon=True).start()
        return self.status

    def run(self, roots, include_zip, on_complete):
        from concurrent.futures import as_completed
        try:
            found = []
            counts = Counter()
            with ThreadPoolExecutor(max_workers=min(6, len(roots))) as workers:
                futures = [workers.submit(scan_root, root, include_zip) for root in roots]
                for future in as_completed(futures):
                    projects, coverage = future.result()
                    found.extend(projects)
                    counts.update(coverage)
                    self.status = {**self.status, "completed": self.status["completed"] + 1, "placements": len(found)}
            by_hash = {}
            for entry in sorted(found, key=lambda item: (not bool(item["audio"]), "backup" in item["locations"][0]["role"].casefold(), bool(item["locations"][0]["member"]), item["source"].casefold())):
                saved = by_hash.setdefault(entry["id"], entry)
                if saved is not entry:
                    entry["locations"][0]["source"] = False
                    saved["locations"].extend(entry["locations"])
                    existing = {clip["id"] for clip in saved["audio"]}
                    saved["audio"].extend(clip for clip in entry["audio"] if clip["id"] not in existing)
            projects = sorted(by_hash.values(), key=lambda item: item["modified"], reverse=True)
            families = defaultdict(set)
            for entry in projects:
                entry["copies"] = [location["path"] for location in entry["locations"]]
                parents = {str(Path(location["path"]).parent).casefold() for location in entry["locations"]}
                family = re.sub(r"(?i)[ _-]+(?:v(?:er)?|rev|take|mix)\s*\d+[a-z]?$", "", entry["name"]).strip().casefold()
                keys = [(parent, family) for parent in parents if family not in {"", "untitled", "project", "new project"}]
                entry["family"] = keys
                for key in keys:
                    families[key].add(entry["id"])
            for entry in projects:
                entry["related"] = sorted({item for key in entry.pop("family") for item in families[key]} - {entry["id"]})
            audio_copies = sum(len(item["audio"]) for item in projects)
            flp_bytes = sum(item["bytes"] for item in projects)
            audio_bytes = sum(clip["bytes"] for item in projects for clip in item["audio"])
            metrics = {"projects":len(projects), "withAudio":sum(bool(item["audio"]) for item in projects), "audioCopies": audio_copies,
                       "noPlaylist":sum(item["playlist"] == "No Playlist clips" for item in projects), "flpBytes":flp_bytes,
                       "audioBytes":audio_bytes, "copyBytes":flp_bytes + audio_bytes}
            catalog = {"target": str(self.target), "projects": projects, "metrics": metrics, "onboarding": True}
            roots_index = summarize(projects, default=roots[0], inspect_archives=include_zip)
            self.directory.mkdir(parents=True, exist_ok=True)
            book = self.directory / "inventory-next.xlsx"
            workbook(book, projects, roots, counts)
            book.replace(self.directory / "FL Studio inventory.xlsx")
            for name, value in (("catalog.json", catalog), ("locations.json", roots_index)):
                temp = self.directory / (name + ".next")
                temp.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
                temp.replace(self.directory / name)
            on_complete()
            self.status = {"state": "complete", "projects":len(projects), "placements":len(found), "coverage":dict(counts)}
        except (OSError, ValueError, ImportError) as error:
            self.status = {"state": "failed", "error": str(error)}
