"""Summarize inventoried project folders and ZIP contents without extracting files."""

from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
from zipfile import BadZipFile, ZipFile


HERE = Path(__file__).resolve().parent
AUDIO = {".wav", ".mp3", ".aif", ".aiff", ".flac", ".ogg", ".m4a"}
LOOP = re.compile(r"(?i)(?<![A-Za-z])loops?(?![A-Za-z])")


def folder_key(path):
    for parent in reversed(path.parents):
        if parent.name.casefold() in {"projects", "fl studio projects", "fl projects", "flps", "flp projects"}:
            return parent
    return path.parent


def summarize_zip(path):
    try:
        with ZipFile(path) as archive:
            files = [item.filename for item in archive.infolist() if not item.is_dir()]
        audio = [name for name in files if Path(name).suffix.casefold() in AUDIO]
        action = LOOP.search(Path(path).stem) or any(LOOP.search(name) for name in audio)
        return {"audio": len(audio), "mp3": sum(name.casefold().endswith(".mp3") for name in audio),
                "loop": bool(audio and action)}
    except (BadZipFile, OSError):
        return {"audio": None, "mp3": None, "loop": False}


def summarize(projects, default=None, inspect_archives=True):
    default = default or Path.home()
    counts = defaultdict(dict)
    all_archives = set()

    def add(scope, path, project, location):
        key = str(path).casefold()
        row = counts[scope].setdefault(key, {"path": str(path), "ids": set(), "files": 0, "bytes": 0, "archives": set()})
        row["ids"].add(project["id"])
        row["files"] += 1
        row["bytes"] += project["bytes"] or 0
        if location.get("member"):
            row["archives"].add(location["path"])

    for project in projects:
        locations = project.get("locations") or [{"path": project["source"]}]
        for location in locations:
            path = Path(location["path"])
            add("drives", Path(path.anchor), project, location)
            add("folders", path.parent, project, location)
            add("roots", folder_key(path), project, location)
            if path.is_relative_to(default):
                add("default", default, project, location)
            if location.get("member"):
                all_archives.add(location["path"])

    def stats(row):
        return {**row, "ids": sorted(row["ids"]), "archives": len(row["archives"])}

    with ThreadPoolExecutor(max_workers=8) as pool:
        archives = sorted(all_archives)
        inspected = dict(zip(archives, pool.map(summarize_zip, archives), strict=True)) if inspect_archives else {}
    return {"default": next((stats(row) for row in counts["default"].values()),
                            {"path": str(default), "ids": [], "files": 0, "bytes": 0, "archives": 0}),
            "drives": [stats(row) for row in counts["drives"].values()],
            "roots": [stats(row) for row in counts["roots"].values()],
            "folders": [stats(row) for row in counts["folders"].values()],
            "archives": inspected}


if __name__ == "__main__":
    projects = json.loads((HERE / "catalog.json").read_bytes())["projects"]
    output = summarize(projects)
    (HERE / "locations.json").write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print({"default": len(output["default"]["ids"]), "drives": len(output["drives"]), "roots": len(output["roots"]),
           "folders": len(output["folders"]), "archives": len(output["archives"]),
           "loopArchives": sum(meta["loop"] for meta in output["archives"].values())})
