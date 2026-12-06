# FL Library

<img src="docs/logo.svg" width="64" height="64" alt="Bold FL lettermark" />

A local browser library for FL Studio saves, listening copies, and the versions and backups spread across your drives.

![Project library with FL Studio versions, artist and album, tempo, keys, and the player](docs/screenshots/01-project-library.jpg)

## Start on Windows

Install Python 3.12 or later, Node.js, pnpm, and FFmpeg. FL Studio is needed for project rendering. Ollama is optional for local artwork and tag suggestions.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
pnpm install --frozen-lockfile
pnpm build
.\.venv\Scripts\python .\serve.py --open
```

Open [FL Library](http://127.0.0.1:17485/) and choose **Start scan**. Leave the folder list empty to scan available Windows drives, or enter one absolute folder per line. ZIP scanning is optional. The inventory groups byte-identical saves and records paths, revisions, FL Studio builds, dates, backups, Playlist indicators, and same-name MP3s. Unavailable folders and files are counted in the Excel report.

### Try the demo

The demo uses fictional project names and synthetic audio. It has its own catalog and never needs a personal media folder.

```powershell
.\.venv\Scripts\python .\demo.py
.\.venv\Scripts\python .\serve.py --data-dir demo-data --port 17486 --open
```

## Browse and listen

- Sort and filter the List or Gallery, inspect exact copies and likely related versions, and browse the three-month beat calendar. Day-number names such as `2026 026` resolve to a calendar date.
- Play a matched song by double-clicking it or pressing Enter. The bottom player follows the current results order and puts the like heart next to the cover. The player’s **History** tab shows recent plays and the **Queue** tab shows what’s lined up. The sidebar opens the full history.
- Drag a playable title onto a sidebar playlist. If the sidebar has no playlists, drop the title on **Drop to create a playlist**, then give it a name. The dropped song becomes the first track. The project inspector also has an **Add to playlist** menu.
- Click **+** beside a project’s tags to pick from tags and genres already in the library or create a new one. Click **Done** to save. Project search includes custom tags.
- Open **Lyrics** in the right panel to write, paste, or edit lyrics. Both Rich text and HTML mode recognize ChatGPT Markdown and pasted HTML. Section labels such as `**[Verse 1]**` become headings above their lyric lines. Older drafts with raw Markdown are formatted on open and can be saved in the new layout. The **Lyrics** badge opens saved lyrics or gives access to lyrics embedded in a local MP3. Select text and choose **Text color** for a preset or custom color. The full-screen editor keeps **References** beside the lyrics.
- Use the information or MP3 tag icon in a project row to open its full-screen editor. The sidebar editors also have expand buttons. Form drafts stay available as you expand and collapse.
- Click an artist, album, or date in a row or the player to open its library page. **Browse** lists artists, albums, dates, and tags. Personal tags and MP3 genres appear as links on the rows that use them.
- Open **MP3 tags** for clickable suggestions drawn from the library and common values. Saving creates a managed MP3 version and makes it the active song. Changes appear in the player and in the row’s title, artist, and album fields. The inventoried source and prior tagged copies stay available.
- Use **Scan BPM and key** on a matched MP3. The app estimates tempo and musical key from up to the first 90 seconds, then shows musical, Camelot, and Open Key notation. Embedded tags take precedence over estimates. For example, `C# Minor` is `12A` and `5m`. [Camelot reference](https://mixedinkey.com/camelot-wheel-/) · [Open Key reference](https://docs.native-instruments.com/ni-tech-manuals/traktor-pro-manual/en/global-concepts)
- Open **Album desk** for 14 cover templates, custom palettes, and optional local AI. Cover drafts can be embedded when saving tags. The player’s keyboard button lists seek, track, and navigation shortcuts.

## Projects without a listening copy

**Find source MP3s** can play an available MP3 referenced by the FLP or found in its source folder. Use Repeat in the dock to audition it as a loop. A source clip is a separate asset and may be an input sample.

Use **Render MP3** to send an arranged project to an installed FL Studio version. The finished render appears in the library. Missing plugins, missing samples, and projects without a usable arrangement can require opening FL Studio and exporting manually. Browser playback uses rendered audio. [Image-Line command-line export](https://www.image-line.com/fl-studio-learning-content/fl-studio-online-manual/html/fformats_save_export.htm#Command_line_export_options)

## Where the files are

| Item | Location |
|---|---|
| Excel inventory | **Inventory workbook** in the sidebar, or `Data/FL Studio inventory.xlsx` |
| Scanned projects and folder index | `Data/catalog.json` and `Data/locations.json` |
| Library database and backup | `Data/fl-library.sqlite3` or **Back up database** in the sidebar |
| Managed MP3s, cover drafts, and FL Studio renders | `Data/Tagged MP3s`, `Data/Artwork Drafts`, and `Data/Renders` |

Use `--data-dir` to choose a different data directory. The server binds to loopback. This repository contains the app, demo generator, and demo screenshots. Personal catalogs, projects, audio files, and listening history are saved on the computer running the app.

The first run copies settings from any existing `library-notes.json` and `music-library.json` into SQLite. The database stores the project and location index, notes, tags, lyrics with embedded images and reference notes, likes, playlists, listening history, and references to managed audio. Back up media files and cover drafts separately.

To open a backup without replacing the current library, place the downloaded `fl-library.sqlite3` in an empty directory and launch `serve.py --data-dir <directory> --port 17486 --open`. The restored catalog uses its recorded paths, so connect the original drives and restore any managed media folders you want to use.

## In-app screenshots

All screenshots use the fictional demo catalog.

| | |
|---|---|
| **Project gallery** <br> ![Project cards](docs/screenshots/02-project-gallery.jpg) | **Project roots** <br> ![Ranked project roots](docs/screenshots/03-project-roots.jpg) |
| **Exact folders** <br> ![Exact project directories](docs/screenshots/04-exact-folders.jpg) | **Beat calendar** <br> ![Three-month beat calendar](docs/screenshots/05-beat-calendar.jpg) |
| **Playlist** <br> ![Blue Hour playlist](docs/screenshots/06-playlist.jpg) | **Liked songs** <br> ![Liked songs workspace](docs/screenshots/07-liked-songs.jpg) |
| **Listening history** <br> ![Local listening history](docs/screenshots/08-listening-history.jpg) | **MP3 tag editor** <br> ![MP3 fields and artwork](docs/screenshots/09-mp3-tag-editor.jpg) |
| **Tag autocomplete** <br> ![Artist suggestions](docs/screenshots/10-tag-autocomplete.jpg) | **Album Desk** <br> ![Artwork templates and album preview](docs/screenshots/11-album-desk.jpg) |
| **Local AI artwork** <br> ![Album artwork AI tools](docs/screenshots/12-local-ai-cover.jpg) | **Keyboard shortcuts** <br> ![Playback shortcut guide](docs/screenshots/13-keyboard-shortcuts.jpg) |
| **Themes** <br> ![Appearance choices](docs/screenshots/14-themes.jpg) | **App icons** <br> ![Icon picker with the Bold FL logo](docs/screenshots/15-app-icons.jpg) |
| **Project details** <br> ![Project metadata and audio analysis](docs/screenshots/16-project-details.jpg) | **Render missing audio** <br> ![Render button on a project with no MP3](docs/screenshots/17-render-missing-audio.jpg) |
