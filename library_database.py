"""Store local library data and create portable SQLite snapshots."""

from contextlib import closing, contextmanager
import json
import sqlite3
from tempfile import TemporaryDirectory
from pathlib import Path


class LibraryDatabase:
    def __init__(self, directory):
        self.path = directory / "fl-library.sqlite3"
        with self.connect() as db:
            db.execute("CREATE TABLE IF NOT EXISTS library_data (name TEXT PRIMARY KEY, payload TEXT NOT NULL)")
            db.execute("""CREATE TABLE IF NOT EXISTS lyrics (
                project_id TEXT PRIMARY KEY, html TEXT NOT NULL, author TEXT NOT NULL DEFAULT '',
                references_text TEXT NOT NULL DEFAULT ''
            )""")
            lyric_columns = {column[1] for column in db.execute("PRAGMA table_info(lyrics)")}
            if "author" not in lyric_columns:
                db.execute("ALTER TABLE lyrics ADD COLUMN author TEXT NOT NULL DEFAULT ''")
            if "references_text" not in lyric_columns:
                db.execute("ALTER TABLE lyrics ADD COLUMN references_text TEXT NOT NULL DEFAULT ''")
            for key, filename in (("music", "music-library.json"), ("notes", "library-notes.json")):
                if db.execute("SELECT 1 FROM library_data WHERE name = ?", (key,)).fetchone() is None:
                    source = directory / filename
                    value = json.loads(source.read_bytes()) if source.is_file() else {}
                    db.execute("INSERT INTO library_data VALUES (?, ?)", (key, json.dumps(value, ensure_ascii=False)))

    @contextmanager
    def connect(self):
        with closing(sqlite3.connect(self.path)) as db, db:
            yield db

    def read(self, name, default=None):
        with self.connect() as db:
            row = db.execute("SELECT payload FROM library_data WHERE name = ?", (name,)).fetchone()
        return json.loads(row[0]) if row else default

    def write(self, **data):
        with self.connect() as db:
            db.executemany("INSERT OR REPLACE INTO library_data VALUES (?, ?)",
                           [(name, json.dumps(value, ensure_ascii=False)) for name, value in data.items()])

    def lyrics(self, project_id):
        with self.connect() as db:
            row = db.execute("SELECT html, author, references_text FROM lyrics WHERE project_id = ?", (project_id,)).fetchone()
        return dict(zip(("html", "author", "references"), row or ("", "", "")))

    def save_lyrics(self, project_id, html, author, references=None):
        with self.connect() as db:
            db.execute("""INSERT INTO lyrics (project_id, html, author, references_text) VALUES (?, ?, ?, COALESCE(?, ''))
                          ON CONFLICT(project_id) DO UPDATE SET html = excluded.html, author = excluded.author,
                          references_text = COALESCE(?, lyrics.references_text)""",
                       (project_id, html, author, references, references))

    def lyric_projects(self):
        with self.connect() as db:
            return [row[0] for row in db.execute("SELECT project_id FROM lyrics WHERE length(trim(html)) > 0")]

    def backup(self):
        with TemporaryDirectory() as folder:
            copy = Path(folder) / self.path.name
            with self.connect() as source, closing(sqlite3.connect(copy)) as target:
                source.backup(target)
            return copy.read_bytes()
