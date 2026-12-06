import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  AudioLines, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleHelp, Copy, Disc3, Download,
  Compass, FileAudio, FileText, FolderOpen, FolderTree, HardDrive, Info, LayoutGrid, LibraryBig, List, ListMusic, Maximize2,
  Moon, Music2, Play, Plus, Search, Star, Sun, Tag, X, Palette, ZoomIn,
} from "lucide-react";
import "@fontsource-variable/geist/index.css";
import "./style.css";
import { Mp3Tagger, MusicPlayer } from "./media.jsx";
import { getJSON } from "./api.js";
import { BrandIcon, BrandName, IconPicker, iconIdeas } from "./brand.jsx";
import { AlbumDesk } from "./album.jsx";
import { ThemePicker, themes } from "./themes.jsx";
import { AnalyzeButton, blankMusic, dragTrack, LikeButton, PlaylistNav, PreviewTools, ScanForm, TonalTags, TrackHistory, TrackSummary } from "./music_ui.jsx";
import { CalendarWorkspace, ExplorerButton, LocationsWorkspace } from "./workspaces.jsx";
import { creativeDate, dateText, dayNumberParts } from "./beat_dates.js";
import { ignoreShortcut, projectKey, shortcutGroups } from "./keyboard.js";
import { AddTagButton, QuickTags, tagSuggestions } from "./quick_tags.jsx";
import { LyricsEditor } from "./lyrics.jsx";
import { BrowseDirectory, BrowseLink, BrowseProfile, browseEntry, buildBrowseIndex, projectDates, readBrowseRoute } from "./catalog_browse.jsx";
import { EditorSurface } from "./editor_surface.jsx";

const count = new Intl.NumberFormat("en-GB");
const dates = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
const collator = new Intl.Collator(undefined, { numeric: true });
const NAV = [
  ["projects", "Projects", LibraryBig],
  ["songs", "Songs", Music2],
  ["releases", "Releases", Disc3],
  ["browse", "Browse", Compass],
  ["starred", "Starred", Star],
  ["locations", "Locations", FolderTree],
  ["calendar", "Calendar", CalendarDays],
];
const PAGE_SIZES = ["20", "100", "250", "500", "all"];
const ZOOM_LEVELS = Array.from({ length: 11 }, (_, index) => String(80 + index * 5));
const SORTS = [
  ["new", "Newest first"], ["old", "Least recently modified"],
  ["created-new", "Newest file creation"], ["created-old", "Oldest file creation"],
  ["size-big", "Largest FLP first"], ["size-small", "Smallest FLP first"],
  ["locations-many", "Most file locations"], ["locations-few", "Fewest file locations"],
  ["name", "Name A to Z"], ["name-reverse", "Name Z to A"],
  ["playlist", "Playlist status A to Z"], ["playlist-reverse", "Playlist status Z to A"],
  ["duration", "Longest MP3 first"], ["duration-short", "Shortest MP3 first"],
];
const stages = ["Sketch", "In progress", "Ready to mix", "Ready to release", "Released", "On hold"];
const blankNotes = { displayName: "", kind: "Project", stage: "", song: "", release: "", note: "", favorite: false, loopStatus: "", tags: [] };
const playlistNames = {
  "Playlist has clips": "Arranged",
  "No Playlist clips": "No clips",
  "Legacy Playlist blocks": "Legacy blocks",
  "Playlist data present": "Playlist found",
  "Clips in another arrangement": "Other arrangement",
  "Unknown": "Check manually",
};

function savesLabel(number) {
  return `${count.format(number)} ${number === 1 ? "save" : "saves"}`;
}

function bytes(n, exact = false) {
  if (n == null) return "Unknown";
  if (exact || n < 1000) return `${count.format(n)} B`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} GB`;
  return n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`;
}

function duration(seconds) {
  if (!Number.isFinite(seconds)) return "—";
  const time = Math.round(seconds);
  return `${Math.floor(time / 60)}:${String(time % 60).padStart(2, "0")}`;
}

function dateLabel(text) {
  if (!text) return "Undated";
  const parts = text.slice(0, 10).split("-").map(Number);
  return dates.format(new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])));
}

function displayName(project, entries) {
  const label = entries[project.id]?.displayName;
  if (label) return label;
  const encoded = dayNumberParts(project.name);
  if (!encoded) return project.name;
  const title = project.title?.trim();
  return encoded.name || (title && !dayNumberParts(title) ? title : "Untitled beat");
}

function trackFor(project, audio) {
  const projectDateKey = projectDates(project)[0];
  return { ...audio, projectId: project.id, projectName: project.name, projectDateKey,
    projectDate: projectDateKey ? dateLabel(projectDateKey) : "" };
}

function loopLabel(project, entry) {
  if (entry?.loopStatus === "Loop only") return "Loop only";
  if (entry?.loopStatus === "Full arrangement") return "";
  if (project.playlist === "No Playlist clips" && project.notesPresent === "Yes") return "Pattern-only";
  if (project.audio.some(audio => audio.seconds > 0 && audio.seconds <= 30)) return "Short export";
  return "";
}

function audioLabel(project) {
  return project.audio.length ? "MP3 matched" : project.nearbyAudioCount ? "MP3 in folder" : "";
}

function locationCount(project) {
  return project.locations?.length ?? project.copies.length;
}

function backupCount(project) {
  return (project.locations || []).filter(location => /backup|autosave/i.test(location.role || "")).length;
}

function versionCount(project, songIds) {
  return (songIds?.size || 1) + (project.related || []).filter(id => id !== project.id && !songIds?.has(id)).length;
}

function sampleCandidate(project) {
  return project.audio.some(audio => audio.seconds > 0 && audio.seconds <= 24);
}

function packageLocations(project, archives) {
  return [...new Set(project.locations?.filter(location => location.member).map(location => location.path))]
    .map(path => ({ path, ...archives?.[path] }));
}

function projectDateTag(project) {
  return dayNumberParts(project.file) || dayNumberParts(project.name);
}

function collectionName(project, notes, view) {
  const field = view === "songs" ? "song" : "release";
  const kind = view === "songs" ? "Song" : "Release";
  return notes[field] || (notes.kind === kind ? notes.displayName || project.name : "");
}

function usePreference(name, fallback, choices) {
  const key = `fl-library:${name}`;
  const [value, setValue] = useState(() => {
    try {
      const saved = localStorage.getItem(key);
      return choices.includes(saved) ? saved : fallback;
    } catch {
      return fallback;
    }
  });
  function update(next) {
    setValue(next);
    try { localStorage.setItem(key, next); } catch { /* Session preference remains available. */ }
  }
  return [value, update];
}

function Layout({ children, dock, zoom, metrics, view, onView, onPlan, onIcons, icon, notes, projects, theme, onTheme, onThemes, listening, onScan }) {
  const starred = Object.values(notes).filter(entry => entry.favorite).length;
  const songs = new Set(projects.map(p => collectionName(p, notes[p.id] || blankNotes, "songs")).filter(Boolean)).size;
  const releases = new Set(projects.map(p => collectionName(p, notes[p.id] || blankNotes, "releases")).filter(Boolean)).size;
  const totals = { projects: metrics.projects, songs, releases, starred };
  return (
    <div className="app-shell" style={{ "--workspace-zoom": Number(zoom) / 100 }}>
      <aside className="sidebar">
        <div className="brand">
          <BrandIcon icon={icon} id="library-brand-icon" />
          <BrandName />
        </div>
        <nav aria-label="Library views">
          <div className="nav-label" aria-hidden="true">Workspace</div>
          {NAV.map(([id, label, Icon]) => (
            <button key={id} className={view === id ? "nav-button selected" : "nav-button"} onClick={() => onView(id)}
              aria-current={view === id ? "page" : undefined}>
              <Icon size={18} aria-hidden="true" /><span>{label}</span>{totals[id] != null && <small>{count.format(totals[id])}</small>}
            </button>
          ))}
        </nav>
        {listening}
        <div className="sidebar-bottom">
          <button className="nav-button copy-nav" onClick={onPlan}><FolderTree size={17} /> <span>Copy plan</span></button>
          <a className="nav-button" href="/api/notes?download"><Download size={17} /> <span>Export notes</span></a>
          <a className="nav-button" href="/api/database-backup" download><Download size={17} /> <span>Back up database</span></a>
          <button className="nav-button" onClick={onScan}><HardDrive size={17} /> <span>Scan projects</span></button>
          <a className="nav-button" href="/api/inventory-workbook" download="FL Studio inventory.xlsx"><Download size={17} /> <span>Inventory workbook</span></a>
          <button className="nav-button" onClick={onIcons}><Palette size={17} /> <span>App icons</span></button>
          <button className="nav-button" onClick={onThemes}><Sun size={17} /> <span>Themes</span></button>
          <button className="nav-button theme-button" onClick={() => onTheme(theme === "dark" || theme === "midnight" ? "light" : "dark")}
            aria-label={theme === "dark" || theme === "midnight" ? "Switch to light appearance" : "Switch to dark appearance"}>
            {theme === "dark" || theme === "midnight" ? <Sun size={17} /> : <Moon size={17} />}
            <span>{theme === "dark" || theme === "midnight" ? "Light appearance" : "Dark appearance"}</span>
          </button>
          <div className="local"><span /> Local library</div>
        </div>
      </aside>
      <main>{children}</main>
      {dock}
    </div>
  );
}

function ZoomControl({ zoom, onChange }) {
  return <div className="workspace-zoom">
    <ZoomIn size={16} aria-hidden="true" />
    <span className="zoom-caption" aria-hidden="true">Zoom</span>
    <input type="range" min={ZOOM_LEVELS[0]} max={ZOOM_LEVELS.at(-1)} step="5" value={zoom}
      aria-label="Workspace zoom" aria-valuetext={`${zoom}%`} title="Scale project rows, cards and inspector"
      onChange={event => onChange(event.target.value)} />
    <button type="button" onClick={() => onChange("100")} title="Reset to 100%" aria-label={`Reset workspace zoom, currently ${zoom}%`}>{zoom}%</button>
  </div>;
}

function Overview({ metrics, archiveVerified, onPlan, setFilter }) {
  const cards = [
    [LibraryBig, "Distinct saves", count.format(metrics.projects), "Byte-identical copies grouped", ""],
    [FileAudio, "With matching MP3", count.format(metrics.withAudio), `${count.format(metrics.audioCopies)} MP3 placements`, "with-audio"],
    [ListMusic, "No Playlist clips", count.format(metrics.noPlaylist), "Includes pattern-only sketches", "no-playlist"],
    [HardDrive, archiveVerified ? "Verified archive size" : "Proposed copy size", bytes(metrics.copyBytes), "FLPs and matched MP3s", "plan"],
  ];
  return <div className="overview">{cards.map(([Icon, label, value, subtitle, filter]) => (
    <button key={label} className="metric" onClick={() => filter === "plan" ? onPlan() : setFilter(filter)}>
      <span className="metric-title"><Icon size={18} />{label}</span>
      <strong>{value}</strong><span className="metric-note">{subtitle}</span>
    </button>
  ))}</div>;
}

function Select({ label, value, onChange, children }) {
  return <select aria-label={label} value={value} onChange={e => onChange(e.target.value)}>{children}</select>;
}

function PlaylistTag({ playlist }) {
  const tone = playlist === "No Playlist clips" ? "amber" : playlist === "Playlist has clips" ? "mint" : "neutral";
  return <span className={`tag ${tone}`} title={playlist}>{playlistNames[playlist] || playlist}</span>;
}

function SortColumn({ label, columnClass, sort, levels, reverseMark = false, onSort }) {
  const active = levels.includes(sort);
  const descending = active && (reverseMark ? sort === levels[0] : sort === levels[1]);
  const next = sort === levels[0] ? levels[1] : levels[0];
  return <th className={columnClass} scope="col" aria-sort={active ? descending ? "descending" : "ascending" : undefined}>
    <button className="column-sort" onClick={() => onSort(next)} aria-label={`Sort by ${label.toLowerCase()}`}>
      {label}{active ? (descending ? <ChevronDown size={13} /> : <ChevronUp size={13} />) : null}
    </button>
  </th>;
}

function SaveTags({ project, entry, archives, songIds, label, onEdit, genre, hasLyrics, onLyrics }) {
  const loop = loopLabel(project, entry);
  const audio = audioLabel(project);
  const packs = packageLocations(project, archives);
  const drives = [...new Set([project.drive, ...(project.locations || []).map(location => location.drive)].filter(Boolean))];
  const day = projectDateTag(project);
  const locations = locationCount(project);
  const versions = versionCount(project, songIds);
  const backups = backupCount(project);
  const personalTags = new Map(
    [...(entry?.tags || []), ...(genre || "").split(/[,;\/]+/)].map(value => [value.trim().toLocaleLowerCase(), value.trim()])
  );
  personalTags.delete("");
  if (hasLyrics) personalTags.delete("lyrics");
  return <span className="save-tags">
    {day && <span className="tag day-tag" title={`Day number date · ${dateText(day.date)}`}>{day.code}</span>}
    {backups > 0 && <span className="tag backup-tag" title={`${count.format(backups)} exact ${backups === 1 ? "backup copy" : "backup copies"}`}>Backed up</span>}
    <span className="tag location-tag" title="Exact file locations">{count.format(locations)} {locations === 1 ? "location" : "locations"}</span>
    <span className="tag version-tag" title="Indexed versions, including song-group saves and likely name-and-folder matches">
      {count.format(versions)} {versions === 1 ? "version" : "versions"}</span>
    {drives.slice(0, 3).map(drive => <span key={drive} className="tag drive-tag" title={`${drive} drive`}>{drive}</span>)}
    {drives.length > 3 && <span className="tag drive-tag" title={drives.slice(3).join(", ")}>+{drives.length - 3} drives</span>}
    {audio && <span className={`tag ${project.audio.length ? "mint" : "neutral"}`}>{audio}</span>}
    {project.sampleMp3?.length > 0 && <span className="tag neutral" title="An MP3 path stored in an FL Studio sampler or audio clip">Uses MP3 sample</span>}
    {sampleCandidate(project) && <span className="tag amber" title="A matched MP3 is 24 seconds or shorter">Possible sample</span>}
    {packs.length > 0 && <span className="tag neutral" title="A copy of this save is inside a ZIP archive">ZIP package</span>}
    {packs.some(pack => pack.loop) && <span className="tag amber" title="ZIP contains audio and uses a loop name">Possible ZIP loop pack</span>}
    {packs.some(pack => pack.mp3 > 0) && <span className="tag neutral">MP3 in ZIP</span>}
    {loop && <span className="tag amber">{loop}</span>}
    {project.saveType && project.saveType !== "Regular" && <span className="tag neutral">{project.saveType}</span>}
    {project.revision && <span className="tag neutral" title={project.revisionBasis}>Rev {project.revision}</span>}
    {[...personalTags].map(([key, tag]) => <BrowseLink key={key} kind="tag" name={tag} className="tag project-custom-tag browse-tag" />)}
    {hasLyrics && <button type="button" className="tag project-custom-tag browse-tag" onClick={() => onLyrics(project)} title="Open lyrics"><FileText size={12} />Lyrics</button>}
    {onEdit && <AddTagButton name={label} onClick={event => onEdit(project, label, event.currentTarget)} />}
  </span>;
}

function LibraryTable({ projects, annotations, active, onSelect, selected, onSelection, toggleStar, sort, onSort, playTrack, onAudition,
  archives, songsByProject, music, onLike, onEditTags, lyricProjects, onLyrics, onInfo, onMp3Info }) {
  return (
    <table>
      <thead><tr><th className="select-cell" scope="col"><span className="sr-only">Select saves</span></th>
        <SortColumn label="Project" columnClass="project-column" sort={sort} levels={["name", "name-reverse"]} onSort={onSort} />
        <SortColumn label="Created" columnClass="date-cell created-cell" sort={sort} levels={["created-new", "created-old"]} reverseMark onSort={onSort} />
        <SortColumn label="Size" columnClass="size-cell" sort={sort} levels={["size-big", "size-small"]} reverseMark onSort={onSort} />
        <SortColumn label="Modified" columnClass="date-cell modified-cell" sort={sort} levels={["new", "old"]} reverseMark onSort={onSort} />
        <SortColumn label="Locations" columnClass="locations-cell" sort={sort} levels={["locations-many", "locations-few"]} reverseMark onSort={onSort} />
        <SortColumn label="Playlist" columnClass="playlist-cell" sort={sort} levels={["playlist", "playlist-reverse"]} onSort={onSort} />
        <SortColumn label="MP3" columnClass="audio-cell" sort={sort} levels={["duration", "duration-short"]} reverseMark onSort={onSort} />
        <th className="star-cell" scope="col"><span className="sr-only">Star</span></th>
      </tr></thead>
      <tbody>{projects.map(project => {
        const audio = project.audio[0];
        const info = music.tracks[audio?.id];
        const title = displayName(project, annotations);
        const label = info?.tags?.title || title;
        const entry = annotations[project.id];
        const date = creativeDate(project);
        return <tr key={project.id} data-project-id={project.id} className={active === project.id ? "active-row" : ""}
          onClick={event => {
            if (event.detail === 1 && !event.target.closest("input, button, a")) {
              event.currentTarget.querySelector(".project-button")?.focus({ preventScroll: true });
              onSelect(project);
            }
          }} onDoubleClick={event => {
            if (!event.target.closest("input, button:not(.project-button), a")) onAudition(project);
          }}>
          <td className="select-cell"><input type="checkbox" checked={selected.has(project.id)}
            onChange={() => onSelection(project.id)} aria-label={`Select ${label}`} /></td>
          <td className="name-cell"><button className="project-button library-entry" onClick={() => onSelect(project)}
            draggable={Boolean(audio)} onDragStart={event => dragTrack(event, audio)}
            onKeyDown={event => projectKey(event, project, onAudition)} aria-keyshortcuts="Enter ArrowUp ArrowDown"
            title={project.audio.length ? "Double-click or press Enter to play" : project.file}>
            <span className="file-icon"><Music2 size={17} /></span>
            <span className="project-text"><strong>{label}</strong>
              {label !== title && <small title={project.file}>{title} · {project.file}</small>}
            </span>
          </button>
            <div className="row-project-tags">
              <TrackSummary info={info} browse />
              <small className="row-project-meta">{[project.version ? `FL ${project.version}` : null, project.revision, entry?.song || entry?.release].filter(Boolean).join(" · ")}
                {date && <> · <BrowseLink kind="date" name={date}>{dateText(date)}</BrowseLink></>}
                {!date && project.modified && <span className="inline-date"> · <BrowseLink kind="date" name={project.modified.slice(0, 10)}>{dateLabel(project.modified)}</BrowseLink></span>}</small>
              <SaveTags project={project} entry={entry} archives={archives} songIds={songsByProject.get(project.id)} label={label} onEdit={onEditTags}
                genre={info?.tags?.genre} hasLyrics={lyricProjects.has(project.id) || project.audio.some(item => music.tracks[item.id]?.hasLyrics)} onLyrics={onLyrics} />
              <span className="save-tags"><TonalTags info={info} /></span>
            </div>
          </td>
          <td className="date-cell created-cell"><BrowseLink kind="date" name={project.created?.slice(0, 10)}>{dateLabel(project.created)}</BrowseLink></td>
          <td className="size-cell">{bytes(project.bytes)}</td>
          <td className="date-cell modified-cell"><BrowseLink kind="date" name={project.modified?.slice(0, 10)}>{dateLabel(project.modified)}</BrowseLink></td>
          <td className="locations-cell">{count.format(locationCount(project))}</td>
          <td className="playlist-cell"><div className="row-status"><PlaylistTag playlist={project.playlist} />
            <button type="button" className="icon-button row-info" onClick={() => onInfo(project)} title="Open full-screen project details"
              aria-label={`Open project info for ${label}`}><Info size={15} /></button></div></td>
          <td className="audio-cell">{audio ? <div className="row-status">
            <button className="audio-badge row-play" onClick={() => playTrack(trackFor(project, audio))}
              aria-label={`Play MP3 for ${label}`}><Play size={13} />{duration(audio.seconds)}</button>
            <button type="button" className="icon-button row-info" onClick={() => onMp3Info(trackFor(project, audio))}
              title="Open full-screen MP3 tags" aria-label={`Open MP3 tags for ${label}`}><Tag size={13} /></button>
          </div> : <span className="empty-dash">—</span>}</td>
          <td className="star-cell"><div className="row-favorites"><LikeButton audio={audio} likes={music.likes} onLike={onLike} compact />
            <button className="icon-button star" aria-label={`${entry?.favorite ? "Unstar" : "Star"} ${label}`}
            aria-pressed={Boolean(entry?.favorite)} onClick={() => toggleStar(project.id)}><Star size={17} fill={entry?.favorite ? "currentColor" : "none"} /></button></div></td>
        </tr>;
      })}</tbody>
    </table>
  );
}

function LibraryGallery({ projects, annotations, active, onSelect, selected, onSelection, toggleStar, onAudition,
  archives, songsByProject, music, onLike, onEditTags, lyricProjects, onLyrics, onInfo, onMp3Info }) {
  return <div className="gallery" aria-label="Project gallery">
    {projects.map(project => {
      const info = music.tracks[project.audio[0]?.id];
      const label = info?.tags?.title || displayName(project, annotations);
      const date = creativeDate(project);
      const note = annotations[project.id];
      const audio = project.audio[0];
      const tone = audio ? "with-audio" : project.playlist === "No Playlist clips" ? "unarranged" : "project";
      return <article key={project.id} data-project-id={project.id} className={`save-card ${active === project.id ? "active-card" : ""}`}>
        <button className="save-card-open library-entry" onClick={() => onSelect(project)} onDoubleClick={() => onAudition(project)}
          draggable={Boolean(audio)} onDragStart={event => dragTrack(event, audio)}
          onKeyDown={event => projectKey(event, project, onAudition)} aria-pressed={active === project.id}
          aria-keyshortcuts="Enter ArrowUp ArrowDown ArrowLeft ArrowRight" title={audio ? "Double-click or press Enter to play" : label}>
          <span className={`save-art ${tone}`} aria-hidden="true">
            <span className="save-glyph">{audio ? <AudioLines size={28} /> : <Music2 size={26} />}</span>
            {audio && <span className="save-audio"><FileAudio size={13} />{duration(audio.seconds)}</span>}
          </span>
          <span className="save-card-name">{label}</span>
          <span className="save-card-data">{[project.version && `FL ${project.version}`, date ? dateText(date) : dateLabel(project.modified)].filter(Boolean).join(" · ")}</span>
          <span className="save-card-data">Created {dateLabel(project.created)} · {bytes(project.bytes)}</span>
          {(project.revision || note?.song || note?.release) && <span className="save-card-data save-card-context">
            {[project.revision, note?.song || note?.release].filter(Boolean).join(" · ")}
          </span>}
        </button>
        <TrackSummary info={info} browse date={projectDates(project)[0]} dateLabel={projectDates(project)[0] ? dateLabel(projectDates(project)[0]) : ""} />
        <div className="save-card-tools">
          <input type="checkbox" checked={selected.has(project.id)} onChange={() => onSelection(project.id)} aria-label={`Select ${label}`} />
          <PlaylistTag playlist={project.playlist} />
          <button type="button" className="icon-button row-info" onClick={() => onInfo(project)}
            title="Open full-screen project details" aria-label={`Open project info for ${label}`}><Info size={15} /></button>
          {audio && <button type="button" className="icon-button row-info" onClick={() => onMp3Info(trackFor(project, audio))}
            title="Open full-screen MP3 tags" aria-label={`Open MP3 tags for ${label}`}><Tag size={13} /></button>}
          <LikeButton audio={audio} likes={music.likes} onLike={onLike} compact />
          <button className="icon-button star" aria-label={`${note?.favorite ? "Unstar" : "Star"} ${label}`}
            aria-pressed={Boolean(note?.favorite)} onClick={() => toggleStar(project.id)}><Star size={17} fill={note?.favorite ? "currentColor" : "none"} /></button>
        </div>
        <SaveTags project={project} entry={note} archives={archives} songIds={songsByProject.get(project.id)} label={label} onEdit={onEditTags}
          genre={info?.tags?.genre} hasLyrics={lyricProjects.has(project.id) || project.audio.some(item => music.tracks[item.id]?.hasLyrics)} onLyrics={onLyrics} />
        <span className="save-tags"><TonalTags info={info} /></span>
      </article>;
    })}
  </div>;
}

function ViewPicker({ layout, setLayout }) {
  return <div className="view-picker" role="group" aria-label="Project view">
    <button aria-pressed={layout === "list"} onClick={() => setLayout("list")}><List size={16} />List</button>
    <button aria-pressed={layout === "gallery"} onClick={() => setLayout("gallery")}><LayoutGrid size={15} />Gallery</button>
  </div>;
}

function PathField({ label, path, explorer = false }) {
  const [copied, setCopied] = useState(false);
  return <div className="path-field"><span>{label}</span><div>
    <code title={path}>{path}</code><button className="icon-button" aria-label={`Copy ${label.toLowerCase()}`}
      onClick={async () => { try { await navigator.clipboard.writeText(path); setCopied(true); setTimeout(() => setCopied(false), 1200); } catch { setCopied(false); } }}>
      {copied ? <Check size={15} /> : <Copy size={15} />}
    </button>{explorer && <ExplorerButton path={path} compact />}
  </div></div>;
}

function LocationPaths({ project }) {
  const locations = project.locations?.length ? project.locations : project.copies.map(path => ({ path }));
  return locations.map(location => <div className="location" key={`${location.path}:${location.member || ""}`}>
    <PathField label={[location.role, location.drive].filter(Boolean).join(" · ") || "Identical FLP"} path={location.path} explorer />
    {location.member && <small>File inside archive · {location.member}</small>}
  </div>);
}

function Details({ project, entry, target, archiveVerified, save, onClose, songNames, releaseNames, related,
  onSelect, playTrack, onQueue, onTags, archives, songIds, music, onLike, onMusic, onTrackUpdate, refreshMusic, activePlaylist,
  onExpand, hasLyrics, onLyrics }) {
  const [draft, setDraft] = useState({ ...blankNotes, ...entry });
  const previous = React.useRef({ ...blankNotes, ...entry });
  const [audioIndex, setAudioIndex] = useState(0);
  const [showPaths, setShowPaths] = useState(true);
  const [state, setState] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const audio = project.audio[audioIndex];
  const track = audio && trackFor(project, audio);
  const info = music.tracks[audio?.id];
  const locations = locationCount(project);
  const codedDate = creativeDate(project);
  const packages = packageLocations(project, archives);
  useEffect(() => {
    const latest = { ...blankNotes, ...entry };
    const last = previous.current;
    previous.current = latest;
    setDraft(d => Object.fromEntries(Object.keys(blankNotes).map(key => [key, d[key] === last[key] ? latest[key] : d[key]])));
  }, [entry]);
  function update(key, value) {
    setDraft(current => ({ ...current, [key]: value }));
    setState("");
  }
  async function onSave(event) {
    event.preventDefault();
    setBusy(true);
    setState("");
    try {
      const changes = await save({ [project.id]: draft });
      setDraft(changes[project.id]);
      setError(false);
      setState("Saved");
    } catch (err) {
      setError(true);
      setState(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="details" id="project-details" aria-label="Project details">
      <div className="details-head">
        <div className="detail-icon"><FolderOpen size={21} /></div>
        {(onExpand || onClose) && <div className="close-detail detail-head-tools">
          {onExpand && <button type="button" className="icon-button" onClick={onExpand} aria-label="Open full-screen project details" title="Full-screen project details"><Maximize2 size={17} /></button>}
          {onClose && <button type="button" className="icon-button" onClick={onClose} aria-label="Close project details"><X size={20} /></button>}
        </div>}
        <h2>{displayName(project, { [project.id]: entry })}</h2>
        <div className="detail-file">{project.file}</div>
        <div className="detail-tags"><PlaylistTag playlist={project.playlist} />
          <span className="tag neutral">{project.version ? `FL ${project.version}` : "Build unknown"}</span>
          {codedDate && <span className="tag neutral">{dateText(codedDate)}</span>}
          <SaveTags project={project} entry={entry} archives={archives} songIds={songIds} genre={info?.tags?.genre}
            hasLyrics={hasLyrics} onLyrics={onLyrics} />
        </div>
      </div>
      <div className="details-body">
        <section className="listen-box" aria-label="MP3 preview">
          <div className="listen-heading"><AudioLines size={19} /><strong>Listening copy</strong>{audio && <span>{duration(audio.seconds)}</span>}</div>
          {audio ? <>
            {project.audio.length > 1 && <Select label="Listening copy" value={audioIndex} onChange={v => setAudioIndex(Number(v))}>
              {project.audio.map((a, i) => <option key={a.id} value={i}>{a.name} · {duration(a.seconds)}</option>)}
            </Select>}
            <div className="listen-actions">
              <button className="secondary" onClick={() => playTrack(track)}><Play size={14} /> Play MP3</button>
              <button className="secondary" onClick={() => onQueue(track)}><Plus size={14} /> Queue</button>
              <button className="secondary" onClick={() => onTags(track)}><Tag size={14} /> Tags</button>
              <LikeButton audio={audio} likes={music.likes} onLike={onLike} />
            </div>
            <small>{audio.name}{audio.match === "Older than FLP" ? " · Older than this save" : ""}</small>
            <TrackSummary info={info} browse />
            <div className="save-tags"><TonalTags info={info} /></div>
            <AnalyzeButton track={track} request={getJSON} onResult={onTrackUpdate} />
            {music.playlists.length > 0 && <Select label="Add to playlist" value="" onChange={id => id && onMusic({action:"add", playlist:id, id:audio.id}, "Added to playlist")}>
              <option value="">Add to playlist…</option>{music.playlists.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </Select>}
            {activePlaylist?.tracks.includes(audio.id) && <button className="text-button" onClick={() => onMusic({action:"remove", playlist:activePlaylist.id, id:audio.id})}>Remove from this playlist</button>}
          </> : <p>No same-name MP3 found for this save.</p>}
        </section>
        <PreviewTools project={project} onPlay={playTrack} onRefresh={refreshMusic} />
        <dl className="fact-grid">
          {codedDate && <div><dt><CalendarDays size={14} />Day number date</dt><dd>{dateText(codedDate)}</dd></div>}
          <div><dt><CalendarDays size={14} />File created</dt><dd>{dateLabel(project.created)}</dd></div>
          <div><dt><CalendarDays size={14} />Modified</dt><dd>{dateLabel(project.modified)}</dd></div>
          <div><dt><HardDrive size={14} />FLP size</dt><dd title={bytes(project.bytes, true)}>{bytes(project.bytes)}</dd></div>
          <div><dt><Copy size={14} />Exact locations</dt><dd>{count.format(locations)}</dd></div>
          {backupCount(project) > 0 && <div><dt><HardDrive size={14} />Exact backup copies</dt><dd>{count.format(backupCount(project))}</dd></div>}
          <div><dt><ListMusic size={14} />Playlist clips</dt><dd>{project.clips ?? "—"}</dd></div>
        </dl>
        {project.title && <p className="project-extra"><strong>Title in FL Studio</strong> {project.title}</p>}
        {project.detail && <p className="project-extra">{project.detail}</p>}
        <button className="text-button paths-toggle" onClick={() => setShowPaths(value => !value)} aria-expanded={showPaths}>
          <FolderTree size={16} />{showPaths ? "Hide file paths" : "Show file paths"}
        </button>
        {showPaths && <>
          <PathField label="Source FLP" path={project.source} explorer />
          <PathField label={archiveVerified ? "Verified archive copy" : "Proposed location"} path={`${target}\\${project.relative}`} explorer={archiveVerified} />
          {audio && <PathField label="Source MP3" path={audio.source} explorer />}
          <details className="all-paths" open><summary>Exact FLP locations ({count.format(locations)})</summary>
            <LocationPaths project={project} />
          </details>
        </>}
        {packages.length > 0 && <details className="all-paths inspector-fold"><summary>ZIP packages ({packages.length})</summary>
          {packages.map(pack => <PathField key={pack.path} path={pack.path} explorer label={[
            pack.loop ? "Possible ZIP loop pack" : "ZIP project package",
            pack.audio != null && `${pack.audio} audio ${pack.audio === 1 ? "file" : "files"}`,
            pack.mp3 > 0 && `${pack.mp3} MP3`,
          ].filter(Boolean).join(" · ")} />)}
        </details>}
        {project.nearbyAudioCount > 0 && <details className="all-paths inspector-fold"><summary>Other MP3s in source folders ({count.format(project.nearbyAudioCount)})</summary>
          <p>These share a folder with this save. Check the filenames to see which belong to this project.</p>
          {project.nearbyAudio.map(path => <PathField key={path} label="MP3 in source folder" path={path} explorer />)}
          {project.nearbyAudioCount > project.nearbyAudio.length && <p>Showing the first {project.nearbyAudio.length} paths.</p>}
        </details>}
        {project.sampleMp3?.length > 0 && <details className="all-paths inspector-fold"><summary>MP3 samples referenced by the FLP ({count.format(project.sampleMp3.length)})</summary>
          <p>These are sample paths saved inside the project. A moved or missing sample can still appear here.</p>
          {project.sampleMp3.map(path => <PathField label="Saved sample path" path={path} key={path} />)}
        </details>}
        {project.sampleMp3 === null && <p className="project-extra">MP3 sample paths could not be read for this save.</p>}
        {related.length > 0 && <details className="all-paths inspector-fold"><summary>Related versions and song saves ({count.format(related.length)})</summary>
          <ul className="related-saves">{related.map(({ item, name, grouped }) => <li key={item.id}>
            <button className="text-button" onClick={() => onSelect(item)}>{name}</button>
            <small>{[dateLabel(item.modified), item.version && `FL ${item.version}`, item.drive].filter(Boolean).join(" · ")}</small>
            <small>{grouped ? "Same song group" : "Name and folder match"}</small>
            <details><summary>Exact file locations ({count.format(locationCount(item))})</summary><LocationPaths project={item} /></details>
          </li>)}</ul>
        </details>}
        <form className="editor" onSubmit={onSave}>
          <h3>Organize</h3>
          <label>Display name<input maxLength={160} value={draft.displayName} placeholder={project.name} onChange={e => update("displayName", e.target.value)} /></label>
          <div className="split">
            <label>Type<Select label="Project type" value={draft.kind} onChange={v => update("kind", v)}>
              {["Project", "Song", "Release"].map(item => <option key={item}>{item}</option>)}
            </Select></label>
            <label>Stage<Select label="Stage" value={draft.stage} onChange={v => update("stage", v)}>
              <option value="">Unsorted</option>{stages.map(item => <option key={item}>{item}</option>)}
            </Select></label>
          </div>
          <label>Loop status<Select label="Loop classification" value={draft.loopStatus} onChange={v => update("loopStatus", v)}>
            <option value="">Auto indicators</option><option>Loop only</option><option>Full arrangement</option>
          </Select></label>
          <label>Song group<input maxLength={160} value={draft.song} placeholder="Group versions of the same song" list="song-groups" onChange={e => update("song", e.target.value)} /></label>
          <label>Release group<input maxLength={160} value={draft.release} placeholder="Single, EP, album or other release" list="release-groups" onChange={e => update("release", e.target.value)} /></label>
          <datalist id="song-groups">{songNames.map(name => <option key={name} value={name} />)}</datalist>
          <datalist id="release-groups">{releaseNames.map(name => <option key={name} value={name} />)}</datalist>
          <label>Notes<textarea rows={3} maxLength={2400} value={draft.note} placeholder="Mix notes, next steps or context" onChange={e => update("note", e.target.value)} /></label>
          <div className="save-line"><button className="primary" disabled={busy} type="submit">{busy ? "Saving…" : "Save changes"}</button>
            <span className={error ? "feedback error" : "feedback"} aria-live="polite">{state}</span></div>
        </form>
      </div>
    </section>
  );
}

function Modal({ title, children, onClose, className = "" }) {
  const dialog = React.useRef(null);
  const titleId = React.useId();
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  return <dialog ref={dialog} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose(); }} className={`modal ${className}`}>
    <div className="modal-head"><h2 id={titleId}>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={20} /></button></div>
    {children}
  </dialog>;
}

function CopyPlan({ data, onClose }) {
  const m = data.metrics;
  const root = data.target;
  return <Modal title={data.archiveVerified ? `Verified archive in ${root}` : "Archive copy plan"} onClose={onClose}>
    <p className="modal-lede">{data.archiveVerified ? "The project saves and matched MP3s were copied and verified by checksum." : "Review the folder layout and storage estimate."} Song and release groups live in the catalog.</p>
    <dl className="plan-totals">
      <div><dt>{count.format(m.projects)} FLP saves</dt><dd>{bytes(m.flpBytes)}</dd></div>
      <div><dt>{count.format(m.audioCopies)} MP3 placements</dt><dd>{bytes(m.audioBytes)}</dd></div>
      <div><dt>FLP + MP3 payload</dt><dd>{bytes(m.copyBytes)} <small>{bytes(m.copyBytes, true)}</small></dd></div>
    </dl>
    <pre className="tree">{root + "\n  Projects\\<Year>\\<Project name> [save ID]\\\n    Original project.flp\n    Audio\\Matched listening copy.mp3\n  Catalog\\\n    catalog.json   copy-plan.csv   library-notes.json\n  App\\\n  README.md"}</pre>
    <p className="plan-foot">The total covers FLP and matched MP3 files. External samples, plugin installations, and new renders have separate storage.</p>
    <div className="modal-footer">{data.archiveVerified ? <a href="/api/archive-verification" className="secondary"><Download size={15} /> Download verification report</a> : <span className="tag amber">Awaiting copy approval</span>}<a href="/api/manifest" className="secondary"><Download size={15} /> Download plan</a></div>
  </Modal>;
}

function BulkEdit({ size, onClose, onApply }) {
  const [field, setField] = useState("song");
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (!value.trim()) return;
    setBusy(true);
    try {
      await onApply(field, value.trim());
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return <Modal title={`Organize ${savesLabel(size)}`} onClose={onClose}>
    <form className="bulk-form" onSubmit={submit}>
      <label>Field<Select label="Field" value={field} onChange={v => { setField(v); setValue(""); }}>
        <option value="song">Song group</option><option value="release">Release group</option><option value="stage">Stage</option>
      </Select></label>
      {field === "stage" ? <label>Stage<Select label="Assign stage" value={value} onChange={setValue}>
        <option value="">Choose a stage</option>{stages.map(stage => <option key={stage}>{stage}</option>)}
      </Select></label> : <label>Group name<input value={value} maxLength={160} onChange={e => setValue(e.target.value)} required /></label>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" type="submit" disabled={busy || !value.trim()}>{busy ? "Saving…" : "Apply to selected saves"}</button>
    </form>
  </Modal>;
}

function compareOptional(a, b, direction) {
  if (a == null || a === "") return b == null || b === "" ? 0 : 1;
  if (b == null || b === "") return -1;
  return direction * (typeof a === "number" ? a - b : collator.compare(a, b));
}

const emptyProjects = [];
const pageIntro = {
  projects: "Browse FL Studio saves and audition listening copies.",
  songs: "Browse your song groups by their project saves.",
  releases: "Browse your release groups by their project saves.",
  starred: "Saves you’ve starred for quick access.",
  locations: "Find cataloged saves across drives, project folders, backups, and ZIPs.",
  calendar: "See when you made beats from dates coded into your filenames.",
  liked: "Listening copies you’ve liked.",
  history: "Tracks you’ve listened to on this device.",
  playlist: "Drag songs here from the project list or add them in project details.",
};

function App() {
  const [data, setData] = useState(null);
  const [music, setMusic] = useState(blankMusic);
  const [lyricProjects, setLyricProjects] = useState(new Set());
  const [browseRoute, setBrowseRoute] = useState(() => readBrowseRoute(location.hash));
  const [playlistId, setPlaylistId] = useState("");
  const [listName, setListName] = useState("");
  const [playlistSeed, setPlaylistSeed] = useState("");
  const [listSaving, setListSaving] = useState(false);
  const [annotations, setAnnotations] = useState({});
  const [tagPicker, setTagPicker] = useState(null);
  const lyricDrafts = React.useRef(new Map());
  const [error, setError] = useState("");
  const [view, setView] = useState(() => readBrowseRoute(location.hash) ? "browse" : "projects");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [year, setYear] = useState("");
  const [stage, setStage] = useState("");
  const [sort, setSort] = useState("new");
  const [locationIndex, setLocationIndex] = useState({});
  const [browseScope, setBrowseScope] = useState(null);
  const [group, setGroup] = useState("");
  const [page, setPage] = useState(0);
  const [loadedPages, setLoadedPages] = useState(1);
  const listRoot = React.useRef(null);
  const sentinel = React.useRef(null);
  const pendingReveal = React.useRef("");
  const [active, setActive] = useState("");
  const [track, setTrack] = useState(null);
  const [playbackSource, setPlaybackSource] = useState("results");
  const [queue, setQueue] = useState([]);
  const [playRequest, setPlayRequest] = useState(0);
  const [taggedTrack, setTaggedTrack] = useState(null);
  const [albumTrack, setAlbumTrack] = useState(null);
  const [draftCovers, setDraftCovers] = useState({});
  const [workbenchTab, setWorkbenchTab] = useState("project");
  const [selection, setSelection] = useState(new Set());
  const [modal, setModal] = useState("");
  const [toast, setToast] = useState("");
  const [layout, setLayout] = usePreference("layout", "list", ["list", "gallery"]);
  const [theme, setTheme] = usePreference("theme", "white", themes.map(item => item.id));
  const [dateMode, setDateMode] = usePreference("date-mode", "file", ["file", "number"]);
  const [icon, setIcon] = usePreference("icon", "original", ["original", ...iconIdeas.map(idea => idea.id)]);
  const [pageSize, setPageSize] = usePreference("page-size", "100", PAGE_SIZES);
  const [zoom, setZoom] = usePreference("workspace-zoom", "100", ZOOM_LEVELS);
  const [paging, setPaging] = usePreference("paging", "pages", ["pages", "infinite"]);

  const refreshMusic = React.useCallback(() => getJSON("/api/music").then(setMusic).catch(error => setToast(error.message)), []);
  useEffect(() => { refreshMusic(); }, [refreshMusic]);
  useEffect(() => {
    getJSON("/api/lyrics-index").then(ids => setLyricProjects(new Set(ids))).catch(error => setToast(error.message));
  }, []);
  useEffect(() => {
    function followBrowseLink() {
      const route = readBrowseRoute(location.hash);
      setBrowseRoute(route);
      setView(current => route ? "browse" : current === "browse" ? "projects" : current);
      if (route) {
        setBrowseScope(null);
        setGroup("");
        setFilter("");
        setQuery("");
        setYear("");
        setStage("");
        setModal("");
        setSort(value => value === "playlist-order" ? "new" : value);
        setPage(0);
        setLoadedPages(1);
        listRoot.current?.scrollTo({ top: 0 });
      }
    }
    window.addEventListener("hashchange", followBrowseLink);
    return () => window.removeEventListener("hashchange", followBrowseLink);
  }, []);
  useEffect(() => {
    function keepDrafts(event) {
      if (lyricDrafts.current.size) event.preventDefault();
    }
    window.addEventListener("beforeunload", keepDrafts);
    return () => window.removeEventListener("beforeunload", keepDrafts);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themes.find(item => item.id === theme).swatches[0]);
  }, [theme]);
  useEffect(() => {
    const svg = document.getElementById("library-brand-icon");
    const favicon = document.querySelector('link[rel="icon"]');
    if (svg && favicon) favicon.href = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
  }, [data, icon]);
  useEffect(() => {
    Promise.all([getJSON("/api/catalog"), getJSON("/api/notes"), getJSON("/api/locations")]).then(([catalog, metadata, locations]) => {
      setData(catalog);
      setAnnotations(metadata);
      setLocationIndex(locations);
      if (!catalog.projects.length && catalog.onboarding) setModal("scan");
      const initial = catalog.projects.slice(0, 20).find(row => row.audio.length) || catalog.projects[0];
      setActive(initial?.id || "");
      if (initial?.audio.length) setTrack(trackFor(initial, initial.audio[0]));
    }).catch(err => setError(err.message));
  }, []);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(""), 3200);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  const projects = useMemo(() => (data?.projects || emptyProjects).map(project => {
    const render = music.renders[project.id];
    return render ? { ...project, audio: [...project.audio, {...render, source: "Local FL Studio render", match: "Library render"}] } : project;
  }), [data, music.renders]);
  const trackIndex = useMemo(() => {
    const result = new Map();
    for (const project of projects) for (const audio of project.audio) if (!result.has(audio.id)) result.set(audio.id, trackFor(project, audio));
    return result;
  }, [projects]);
  const activePlaylist = music.playlists.find(item => item.id === playlistId);
  const knownTags = useMemo(() => tagSuggestions(annotations, music.tracks), [annotations, music.tracks]);
  const browseIndex = useMemo(() => buildBrowseIndex(projects, annotations, music.tracks, lyricProjects),
    [projects, annotations, music.tracks, lyricProjects]);
  const entity = view === "browse" ? browseEntry(browseIndex, browseRoute) : null;
  const archives = locationIndex.archives;
  const songsByProject = useMemo(() => {
    const byName = new Map();
    const groups = new Map();
    for (const item of projects) {
      const name = collectionName(item, annotations[item.id] || blankNotes, "songs").trim().toLocaleLowerCase();
      if (!name) continue;
      if (!byName.has(name)) byName.set(name, new Set());
      const ids = byName.get(name);
      ids.add(item.id);
      groups.set(item.id, ids);
    }
    return groups;
  }, [projects, annotations]);
  const scopedIds = useMemo(() => browseScope ? new Set(browseScope.ids) : null, [browseScope]);
  const encodedDates = useMemo(() => new Map(projects.map(project => [project.id, creativeDate(project)])), [projects]);
  const sortMode = dateMode === "number" ? "day-number" : sort;
  const years = useMemo(() => [...new Set(projects.map(item =>
    (dateMode === "number" ? encodedDates.get(item.id) : item.modified)?.slice(0, 4)).filter(Boolean))].sort().reverse(), [projects, dateMode, encodedDates]);
  const groups = useMemo(() => {
    const values = new Map();
    if (view !== "songs" && view !== "releases") return values;
    for (const item of projects) {
      const name = collectionName(item, annotations[item.id] || blankNotes, view);
      if (name) values.set(name, (values.get(name) || 0) + 1);
    }
    return values;
  }, [view, projects, annotations]);
  const current = projects.find(item => item.id === active);
  const lyricsAudio = current?.audio.find(item => music.tracks[item.id]?.hasLyrics) || current?.audio[0];
  const lyricsTrack = lyricsAudio ? trackFor(current, lyricsAudio) : null;
  const lyricsInfo = music.tracks[lyricsTrack?.id];
  const lyricsTitle = current && (lyricsInfo?.tags?.title || displayName(current, annotations));
  const related = useMemo(() => {
    if (!current) return [];
    const suggestions = new Set(current.related);
    const songIds = songsByProject.get(current.id);
    return projects.flatMap(item => {
      if (item.id === current.id) return [];
      const grouped = Boolean(songIds?.has(item.id));
      return grouped || suggestions.has(item.id) ? [{ item, grouped, name: displayName(item, annotations) }] : [];
    });
  }, [current, projects, annotations, songsByProject]);
  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const selectedTracks = view === "playlist" ? activePlaylist?.tracks || [] : view === "liked" ? music.likes : null;
    const included = selectedTracks ? new Map(selectedTracks.map((id, index) => [id, index])) : null;
    const seen = new Set();
    const list = projects.filter(item => {
      if (scopedIds && !scopedIds.has(item.id)) return false;
      if (view === "browse" && browseRoute?.name && !entity?.projects.has(item.id)) return false;
      const entry = annotations[item.id] || blankNotes;
      const name = collectionName(item, entry, view);
      if ((view === "songs" || view === "releases") && (!name || (group && group !== name))) return false;
      if (view === "starred" && !entry.favorite) return false;
      if (included && !item.audio.some(audio => included.has(audio.id))) return false;
      if (year && !(dateMode === "number" ? encodedDates.get(item.id) : item.modified)?.startsWith(year)) return false;
      if (stage && (entry.stage || "Unsorted") !== stage) return false;
      if (filter === "with-audio" && !item.audio.length || filter === "missing-audio" && item.audio.length
          || filter === "nearby-audio" && !item.nearbyAudioCount
          || filter === "mp3-sample" && !item.sampleMp3?.length
          || filter === "sample-length" && !sampleCandidate(item)
          || filter === "zip" && !packageLocations(item, archives).length
          || filter === "zip-loop" && !packageLocations(item, archives).some(pack => pack.loop)
          || filter === "backed-up" && !backupCount(item)
          || filter === "has-lyrics" && !lyricProjects.has(item.id) && !item.audio.some(audio => music.tracks[audio.id]?.hasLyrics)
          || filter === "loop" && !loopLabel(item, entry)
          || filter === "multiple-locations" && locationCount(item) < 2
          || filter === "versions" && versionCount(item, songsByProject.get(item.id)) < 2
          || filter === "no-playlist" && item.playlist !== "No Playlist clips"
          || filter === "needs-review" && item.playlist !== "Unknown" && item.playlist !== "Playlist data present") return false;
      return !q || [item.name, item.source, item.title, item.version, item.revision, entry.displayName,
        entry.song, entry.release, entry.note, entry.stage, ...(entry.tags || []), loopLabel(item, entry), audioLabel(item), item.saveType, ...(item.sampleMp3 || []),
        ...item.audio.flatMap(audio => Object.values(music.tracks[audio.id]?.tags || {})),
        encodedDates.get(item.id), ...(item.locations || []).flatMap(location => [location.path, location.member])].some(text => (text || "").toLocaleLowerCase().includes(q));
    }).flatMap(item => {
      if (!included) {
        const matching = entity?.projects.get(item.id);
        return matching?.size ? [{ ...item, audio: item.audio.filter(clip => matching.has(clip.id)) }] : [item];
      }
      const audio = item.audio.filter(clip => included.has(clip.id) && !seen.has(clip.id));
      for (const clip of audio) seen.add(clip.id);
      return audio.map(clip => ({...item, audio:[clip]}));
    });
    const name = item => displayName(item, annotations);
    const playlist = item => playlistNames[item.playlist] || item.playlist;
    const seconds = item => item.audio[0]?.seconds;
    const options = {
      new: [item => item.modified, -1], old: [item => item.modified, 1],
      "created-new": [item => item.created, -1], "created-old": [item => item.created, 1],
      "size-big": [item => item.bytes, -1], "size-small": [item => item.bytes, 1],
      "locations-many": [locationCount, -1], "locations-few": [locationCount, 1],
      name: [name, 1], "name-reverse": [name, -1], playlist: [playlist, 1], "playlist-reverse": [playlist, -1],
      duration: [seconds, -1], "duration-short": [seconds, 1],
      "day-number": [item => encodedDates.get(item.id), -1],
      "playlist-order": [item => included?.get(item.audio[0]?.id), 1],
    };
    const [value, direction] = options[sortMode];
    return list.sort((a, b) => compareOptional(value(a), value(b), direction));
  }, [projects, annotations, query, view, filter, year, stage, sortMode, group, archives, scopedIds, dateMode, encodedDates,
    songsByProject, activePlaylist, music.likes, music.tracks, lyricProjects, entity, browseRoute]);
  const pageLimit = pageSize === "all" ? Math.max(filtered.length, 1) : Number(pageSize);
  const lastPage = Math.max(0, Math.ceil(filtered.length / pageLimit) - 1);
  const currentPage = Math.min(page, lastPage);
  const offset = paging === "pages" ? currentPage * pageLimit : 0;
  const end = Math.min(filtered.length, paging === "pages" ? offset + pageLimit : loadedPages * pageLimit);
  const hasMore = paging === "infinite" && end < filtered.length;
  const queuePosition = playbackSource === "queue" ? queue.findIndex(item => item.id === track?.id) : -1;
  const followingQueue = queuePosition >= 0;
  const playingResult = filtered.findIndex(project => project.id === track?.projectId && project.audio.some(audio => audio.id === track.id));

  function findAdjacentTrack(direction) {
    if (!track) return null;
    if (followingQueue) {
      const next = queue[queuePosition + direction];
      return next ? { item: next } : null;
    }
    const start = playingResult >= 0 ? playingResult : direction > 0 ? -1 : filtered.length;
    for (let index = start + direction; index >= 0 && index < filtered.length; index += direction) {
      const project = filtered[index];
      const audio = project.audio.find(candidate => candidate.id !== track.id);
      if (audio) return { item: trackFor(project, audio), index };
    }
    return null;
  }

  const previousTrack = findAdjacentTrack(-1);
  const nextTrack = findAdjacentTrack(1);

  useEffect(() => {
    const id = pendingReveal.current;
    const container = listRoot.current;
    if (!id || !container) return;
    const row = container.querySelector(`[data-project-id="${id}"]`);
    if (!row) return;
    pendingReveal.current = "";
    const viewport = container.getBoundingClientRect();
    const rowBounds = row.getBoundingClientRect();
    const headerHeight = container.querySelector("thead")?.getBoundingClientRect().height || 0;
    const top = viewport.top + headerHeight;
    if (rowBounds.top < top) container.scrollBy({ top: rowBounds.top - top });
    else if (rowBounds.bottom > viewport.bottom) container.scrollBy({ top: rowBounds.bottom - viewport.bottom });
  }, [track?.projectId, currentPage, loadedPages, layout]);

  useEffect(() => {
    if (!hasMore || !sentinel.current || !globalThis.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { observer.disconnect(); setLoadedPages(value => value + 1); }
    }, { root: listRoot.current, rootMargin: "0px 0px 110px 0px" });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [hasMore, end, layout, sortMode, query, filter, stage, year, group, view, browseScope]);

  useEffect(() => {
    function handleShortcut(event) {
      if (ignoreShortcut(event)) return;
      if (event.key === "?") {
        event.preventDefault();
        setModal("shortcuts");
      } else if (event.key === "/") {
        const search = document.querySelector("main .search input");
        if (search) { event.preventDefault(); search.focus(); }
      }
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  function resetResults(nextPage = 0) {
    pendingReveal.current = "";
    setPage(nextPage);
    setLoadedPages(1);
    listRoot.current?.scrollTo({ top: 0 });
  }

  function showWorkbench() {
    const cutoff = view === "calendar" || view === "locations" ? 1240 : 820;
    if (matchMedia(`(max-width: ${cutoff}px)`).matches) document.getElementById("project-workbench")?.scrollIntoView({ behavior: "smooth" });
  }

  function playTrack(item, source = "results") {
    setTrack(item);
    setPlaybackSource(source);
    setPlayRequest(value => value + 1);
  }

  function stepTrack(direction, reveal = true) {
    const next = direction < 0 ? previousTrack : nextTrack;
    if (!next) return;
    playTrack(next.item, followingQueue ? "queue" : "results");
    if (!reveal || followingQueue || !listRoot.current) return;
    pendingReveal.current = next.item.projectId;
    setActive(next.item.projectId);
    const resultPage = Math.floor(next.index / pageLimit);
    if (paging === "pages") setPage(resultPage);
    else setLoadedPages(loaded => Math.max(loaded, resultPage + 1));
  }

  function queueTrack(item) {
    setQueue(items => items.some(queued => queued.id === item.id) ? items : [...items, item]);
    setToast(`${item.name} is in the queue`);
  }

  async function editMusic(body, message) {
    try {
      const updated = await getJSON("/api/music", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)});
      setMusic(previous => ({...previous, ...updated}));
      if (message) setToast(message);
      return updated;
    } catch (error) { setToast(error.message); return null; }
  }

  const likeTrack = (id, value) => editMusic({action:"like", id, value});
  function startPlaylist(id = "") {
    setListName("");
    setPlaylistSeed(id);
    setModal("new-list");
  }

  async function submitPlaylist(event) {
    event.preventDefault();
    const creating = modal === "new-list";
    setListSaving(true);
    const updated = await editMusic(creating ? { action: "create", name: listName, id: playlistSeed || undefined }
      : { action: "rename", name: listName, playlist: playlistId });
    setListSaving(false);
    if (!updated) return;
    setModal("");
    if (creating && playlistSeed) {
      setPlaylistId(updated.playlists.at(-1).id);
      changeView("playlist");
    }
  }

  function openQuickTags(project, name, anchor) {
    setTagPicker({ projectId: project.id, name, anchor });
  }

  function updateTrack(id, info) {
    setMusic(previous => ({ ...previous, tracks: { ...previous.tracks, [id]: info } }));
  }

  function openTags(item, expanded = false) {
    if (!item) return;
    setTaggedTrack(item);
    setWorkbenchTab("tags");
    if (expanded) setModal("expand-tags");
    showWorkbench();
  }

  function openInfo(project) {
    setActive(project.id);
    setWorkbenchTab("project");
    setModal("expand-project");
  }

  function openLyrics(project) {
    setActive(project.id);
    setWorkbenchTab("lyrics");
    setModal("lyrics");
  }

  function saveLyricsFlag(id, hasLyrics) {
    setLyricProjects(previous => {
      const next = new Set(previous);
      if (hasLyrics) next.add(id); else next.delete(id);
      return next;
    });
  }

  function openAlbumDesk(item, tagDraft = null) {
    if (!item) return;
    setAlbumTrack({ ...item, tagDraft });
    setModal("album");
  }

  function setDraftCover(id, cover) {
    setDraftCovers(previous => ({ ...previous, [id]: cover }));
  }

  async function save(changes) {
    const updated = await getJSON("/api/notes", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(changes),
    });
    setAnnotations(previous => ({ ...previous, ...updated }));
    return updated;
  }
  async function toggleStar(id) {
    try {
      const entry = annotations[id] || blankNotes;
      await save({ [id]: { ...entry, favorite: !entry.favorite } });
    } catch (err) {
      setToast(err.message);
    }
  }
  async function bulk(field, value) {
    await save(Object.fromEntries([...selection].map(id => [id, { ...blankNotes, ...annotations[id], [field]: value }])));
    setToast(`Updated ${savesLabel(selection.size)}`);
    setSelection(new Set());
  }
  function changeView(tab) {
    if (tab === "browse") {
      setBrowseRoute({ kind: "artist", name: "", owner: "" });
      location.hash = "#browse/artist";
    } else if (readBrowseRoute(location.hash)) {
      history.replaceState(null, "", location.pathname + location.search);
      setBrowseRoute(null);
    }
    if (tab !== view) window.scrollTo({ top: 0 });
    setView(tab);
    if (tab === "playlist") { setSort("playlist-order"); setDateMode("file"); }
    else if (sort === "playlist-order") setSort("new");
    setGroup("");
    setFilter("");
    setQuery("");
    setYear("");
    setStage("");
    setBrowseScope(null);
    resetResults();
  }
  function browseProjects(scope) {
    changeView("projects");
    setBrowseScope(scope);
    const ids = new Set(scope.ids);
    if (ids.size && !ids.has(active)) setActive(projects.find(project => ids.has(project.id))?.id || "");
    setWorkbenchTab("project");
    window.scrollTo({ top: 0 });
  }
  function selectRow(project) {
    setActive(project.id);
    setWorkbenchTab("project");
    showWorkbench();
  }
  function auditionProject(project) {
    setActive(project.id);
    setWorkbenchTab("project");
    const audio = project.audio[0];
    if (audio) playTrack(trackFor(project, audio));
    else setToast(`No matched MP3 for ${displayName(project, annotations)}`);
  }
  const chooseFilter = value => { setFilter(value); resetResults(); };
  function chooseDateMode(value) {
    if (value !== dateMode) setYear("");
    setDateMode(value);
    resetResults();
  }
  const chooseSort = value => { setSort(value); chooseDateMode("file"); };
  const ResultsView = layout === "gallery" ? LibraryGallery : LibraryTable;
  if (!data) return <div className="loading"><AudioLines size={31} /><h1>FL Library</h1><p role={error ? "alert" : "status"}>{error || "Loading project catalog…"}</p></div>;
  const dock = <MusicPlayer track={track} queue={queue} playRequest={playRequest} request={getJSON} cover={draftCovers[track?.id]}
    liveInfo={music.tracks[track?.id]} likes={music.likes} history={music.history} tracks={trackIndex} metadata={music.tracks}
    onLike={likeTrack} onListen={(item, label) => editMusic({action:"listen", id:item.id, label})}
    onHistory={() => changeView("history")} onHistoryPlay={playTrack}
    canStepBack={Boolean(previousTrack)} canStepForward={Boolean(nextTrack)} followingQueue={followingQueue}
    onStep={stepTrack} onQueuePlay={item => playTrack(item, "queue")} onQueueRemove={id => setQueue(items => items.filter(item => item.id !== id))}
    onTags={openTags} onAlbumDesk={openAlbumDesk} onShortcuts={() => setModal("shortcuts")} />;
  return (
    <Layout dock={dock} zoom={zoom} metrics={data.metrics} projects={projects} notes={annotations} view={view} onView={changeView}
      onPlan={() => setModal("plan")} onIcons={() => setModal("icons")} icon={icon} theme={theme} onTheme={setTheme} onThemes={() => setModal("themes")}
      onScan={() => setModal("scan")} listening={<PlaylistNav music={music} view={view} playlistId={playlistId} onView={changeView}
        onPlaylist={id => { setPlaylistId(id); changeView("playlist"); }} onCreate={startPlaylist}
        onAdd={(playlist,id) => editMusic({action:"add",playlist,id},"Added to playlist")} />}>
      <header className="page-head"><div><h1>{({ projects: "Project library", locations: "Project locations", calendar: "Beat calendar", liked: "Liked songs", history: "Listening history", playlist: activePlaylist?.name || "Playlist" })[view] || NAV.find(row => row[0] === view)?.[1]}</h1>
        <p>{view === "browse" ? "Explore artists, albums, dates, and tags from your local library." : pageIntro[view]}</p></div>
        <div className="page-actions"><ZoomControl zoom={zoom} onChange={setZoom} />
          {view === "playlist" && activePlaylist && <button className="secondary" onClick={() => { setListName(activePlaylist.name); setModal("rename-list"); }}>Rename playlist</button>}
          <button className="secondary header-plan" onClick={() => setModal("plan")}><HardDrive size={17} /> {data.archiveVerified ? "View verified archive" : "Review copy plan"}</button></div>
      </header>
      {view === "projects" && <Overview metrics={data.metrics} archiveVerified={data.archiveVerified} onPlan={() => setModal("plan")} setFilter={chooseFilter} />}
      <div className={`workspace ${view === "calendar" || view === "locations" ? "workspace-wide" : ""}`}>
        {view === "history" ? <TrackHistory events={music.history} tracks={trackIndex} meta={music.tracks} onPlay={playTrack} /> :
          view === "locations" ? <LocationsWorkspace locations={locationIndex} onBrowse={browseProjects} bytes={bytes} /> :
          view === "calendar" ? <CalendarWorkspace projects={projects} nameFor={project => displayName(project, annotations)}
            onSelect={selectRow} onBrowse={browseProjects} onAudition={auditionProject}
            onPlay={project => playTrack(trackFor(project, project.audio[0]))} duration={duration} /> :
          view === "browse" && !browseRoute?.name ? <BrowseDirectory index={browseIndex} kind={browseRoute?.kind || "artist"} /> :
          <section className="results panel" aria-label="Project results">
          {view === "browse" && browseRoute?.name && <BrowseProfile entry={entity} route={browseRoute} index={browseIndex} />}
          <div className="controls">
            <label className="search"><Search size={19} /><input value={query} placeholder="Search projects, builds, or paths…" aria-label="Search projects"
              onChange={e => { setQuery(e.target.value); resetResults(); }} />{query && <button className="icon-button" aria-label="Clear search" onClick={() => { setQuery(""); resetResults(); }}><X size={17} /></button>}</label>
            <div className="filters">
              <Select label="Filter by project status" value={filter} onChange={chooseFilter}>
                <option value="">All saves</option><option value="with-audio">MP3 available</option><option value="missing-audio">No matching MP3</option>
                <option value="no-playlist">No Playlist clips</option><option value="needs-review">Playlist needs review</option>
                <option value="nearby-audio">Other MP3 in source folder</option><option value="mp3-sample">Uses MP3 sample</option>
                <option value="sample-length">Possible samples (24s or less)</option><option value="zip">ZIP packages</option>
                <option value="zip-loop">Possible ZIP loop packs</option>
                <option value="loop">Loop and short-save indicators</option>
                <option value="backed-up">Backed up</option><option value="multiple-locations">Multiple file locations</option>
                <option value="versions">Multiple indexed versions</option><option value="has-lyrics">Has lyrics</option>
              </Select>
              <Select label="Filter by year" value={year} onChange={v => { setYear(v); resetResults(); }}>
                <option value="">All years</option>{years.map(y => <option key={y}>{y}</option>)}
              </Select>
              <Select label="Filter by stage" value={stage} onChange={v => { setStage(v); resetResults(); }}>
                <option value="">All stages</option>{["Unsorted", ...stages].map(s => <option key={s}>{s}</option>)}
              </Select>
              <div className="date-sort-controls">
                <Select label="Sort projects" value={sort} onChange={chooseSort}>
                  {view === "playlist" && <option value="playlist-order">Playlist order</option>}
                  {SORTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </Select>
                <fieldset className="date-sort-modes"><legend className="sr-only">Date sort mode</legend>
                  <label><input type="radio" name="date-mode" checked={dateMode === "file"} onChange={() => chooseDateMode("file")} /> File date</label>
                  <label title="Read YYYY DDD from the filename and sort by that date"><input type="radio" name="date-mode" checked={dateMode === "number"}
                    onChange={() => chooseDateMode("number")} /> Day number date</label>
                </fieldset>
              </div>
              {(view === "songs" || view === "releases") && <Select label="Filter by group" value={group} onChange={v => { setGroup(v); resetResults(); }}>
                <option value="">All groups</option>{[...groups].sort((a, b) => a[0].localeCompare(b[0])).map(([g, total]) =>
                  <option key={g} value={g}>{g} ({total})</option>)}
              </Select>}
            </div>
            {browseScope && <div className="scope-filter" title={browseScope.path}><span>{browseScope.path}</span>
              <button className="icon-button" aria-label="Clear location or calendar filter" onClick={() => { setBrowseScope(null); resetResults(); }}><X size={15} /></button></div>}
          </div>
          <div className="result-heading"><span aria-live="polite">{savesLabel(filtered.length)}</span>
            <div className="result-actions">
              {selection.size > 0 && <div className="bulk-actions"><button className="text-button" onClick={() => setModal("bulk")}>Organize {count.format(selection.size)} selected</button>
                <button className="icon-button" aria-label="Clear selected saves" onClick={() => setSelection(new Set())}><X size={15} /></button></div>}
              <Select label="Items per view" value={pageSize} onChange={value => { setPageSize(value); resetResults(); }}>
                {PAGE_SIZES.map(size => <option key={size} value={size}>{size === "all" ? "All items" : `${size} items`}</option>)}
              </Select>
              <Select label="Scrolling mode" value={paging} onChange={value => { setPaging(value); resetResults(); }}>
                <option value="pages">Pages</option><option value="infinite">Infinite scroll</option>
              </Select>
              <ViewPicker layout={layout} setLayout={value => { setLayout(value); resetResults(); }} />
            </div>
          </div>
          <div className="table-wrap" ref={listRoot} tabIndex={0} aria-label="Scrollable project results">
            {filtered.length ? <ResultsView projects={filtered.slice(offset, end)} annotations={annotations} active={active}
              selected={selection} onSelect={selectRow} toggleStar={toggleStar} sort={sortMode} onSort={chooseSort} playTrack={playTrack}
              onAudition={auditionProject} archives={archives} songsByProject={songsByProject} music={music} onLike={likeTrack} onEditTags={openQuickTags}
              lyricProjects={lyricProjects} onLyrics={openLyrics} onInfo={openInfo} onMp3Info={item => openTags(item, true)} onSelection={id => setSelection(prev => {
                const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next;
              })} /> : <div className="empty"><CircleHelp size={27} /><h2>{!groups.size && (view === "songs" || view === "releases") && !query ? "No groups yet" : "No matching saves"}</h2>
              <p>{!groups.size && (view === "songs" || view === "releases") && !query ? "Assign a group in project details or select several saves and organize them together." : "Try a different search or clear your filters."}</p>
              <button className="secondary" onClick={() => changeView("projects")}>View all projects</button></div>}
            {hasMore && <div className="infinite-sentinel" ref={sentinel} aria-hidden="true" />}
          </div>
          {filtered.length > 0 && <div className="pagination">
            <span aria-live="polite">{count.format(offset + 1)}–{count.format(end)} of {count.format(filtered.length)}</span>
            {hasMore && <button className="text-button" onClick={() => setLoadedPages(value => value + 1)}>Load more</button>}
            {paging === "pages" && pageSize !== "all" && <div><button className="icon-button" disabled={currentPage === 0} onClick={() => resetResults(currentPage - 1)} aria-label="Previous page"><ChevronLeft size={19} /></button>
              <span>{currentPage + 1} / {lastPage + 1}</span>
              <button className="icon-button" disabled={currentPage >= lastPage} onClick={() => resetResults(currentPage + 1)} aria-label="Next page"><ChevronRight size={19} /></button></div>}
          </div>}
        </section>}
        <aside className="right-workbench panel" id="project-workbench" aria-label="Project and audio tools">
          <div className="workbench-tabs" role="group" aria-label="Right panel view">
            <button aria-pressed={workbenchTab === "project"} onClick={() => setWorkbenchTab("project")}><FolderOpen size={16} />Project details</button>
            <button aria-pressed={workbenchTab === "tags"} onClick={() => {
              const initial = taggedTrack || (current?.audio[0] ? trackFor(current, current.audio[0]) : track);
              if (initial) openTags(initial); else setWorkbenchTab("tags");
            }}><Tag size={16} />MP3 tags</button>
            <button aria-pressed={workbenchTab === "lyrics"} onClick={() => setWorkbenchTab("lyrics")}><FileText size={16} />Lyrics</button>
          </div>
          <div className="workbench-scroll" hidden={workbenchTab !== "project"}>
            <EditorSurface title="Project details" expanded={modal === "expand-project"} onClose={() => setModal("")}
              toolbar={current && <>
                {current.audio[0] && <button type="button" className="secondary" onClick={() => openTags(trackFor(current, current.audio[0]), true)}><Tag size={15} />MP3 tags</button>}
                <button type="button" className="secondary" onClick={() => openLyrics(current)}><FileText size={15} />Lyrics</button>
              </>}>
            {current ? <Details key={current.id} project={current} entry={annotations[current.id]} target={data.target} archiveVerified={data.archiveVerified} save={save}
              onExpand={modal === "expand-project" ? null : () => openInfo(current)}
              onClose={modal === "expand-project" ? null : () => setActive("")} onSelect={selectRow} related={related} playTrack={playTrack}
              onQueue={queueTrack} onTags={item => openTags(item, modal === "expand-project")}
              archives={archives} songIds={songsByProject.get(current.id)} music={music} onLike={likeTrack} onMusic={editMusic}
              hasLyrics={lyricProjects.has(current.id) || current.audio.some(item => music.tracks[item.id]?.hasLyrics)} onLyrics={openLyrics}
              onTrackUpdate={updateTrack} refreshMusic={refreshMusic} activePlaylist={view === "playlist" ? activePlaylist : null}
              songNames={[...new Set(Object.values(annotations).map(entry => entry.song).filter(Boolean))]}
              releaseNames={[...new Set(Object.values(annotations).map(entry => entry.release).filter(Boolean))]} /> :
              <p className="workbench-empty">Select a project to inspect its saves and file locations.</p>}
            </EditorSurface>
          </div>
          <div className="workbench-scroll" hidden={workbenchTab !== "tags"}>
            <EditorSurface title="MP3 tags" expanded={modal === "expand-tags"} onClose={() => setModal("")}>
              <Mp3Tagger key={taggedTrack?.id || "empty"} track={taggedTrack} request={getJSON} cover={draftCovers[taggedTrack?.id]}
                liveInfo={music.tracks[taggedTrack?.id]} metadata={music.tracks} onUpdate={updateTrack}
                onCover={cover => setDraftCover(taggedTrack.id, cover)} onAlbumDesk={openAlbumDesk}
                onExpand={modal === "expand-tags" ? null : () => openTags(taggedTrack, true)}
                onLyrics={projects.some(item => item.id === taggedTrack?.projectId) ? () => openLyrics(projects.find(item => item.id === taggedTrack.projectId)) : null} />
            </EditorSurface>
          </div>
          {workbenchTab === "lyrics" && modal !== "lyrics" && <div className="workbench-scroll"><div className="workbench-scaled">
            {current ? <LyricsEditor key={current.id} id={current.id} title={lyricsTitle} drafts={lyricDrafts}
              track={lyricsTrack} info={lyricsInfo} onAnalyze={updateTrack} onSaved={saveLyricsFlag} onExpand={() => setModal("lyrics")} />
              : <p className="workbench-empty">Select a project to edit its lyrics.</p>}
          </div></div>}
        </aside>
      </div>
      {modal === "plan" && <CopyPlan data={data} onClose={() => setModal("")} />}
      {modal === "scan" && <Modal title="Scan your FL Studio library" onClose={() => setModal("")}><ScanForm onComplete={() => {
        Promise.all([getJSON("/api/catalog"), getJSON("/api/locations")]).then(([catalog, locations]) => {
          setData(catalog); setLocationIndex(locations); refreshMusic();
        }).catch(error => setToast(error.message));
      }} /></Modal>}
      {modal === "bulk" && <BulkEdit size={selection.size} onApply={bulk} onClose={() => setModal("")} />}
      {tagPicker && <QuickTags key={tagPicker.projectId} picker={tagPicker}
        tags={annotations[tagPicker.projectId]?.tags || blankNotes.tags} suggestions={knownTags} onClose={() => setTagPicker(null)}
        onSave={tags => save({ [tagPicker.projectId]: { tags } })} />}
      {modal === "lyrics" && current && <Modal title="Lyrics editor" className="lyrics-modal" onClose={() => setModal("")}>
        <LyricsEditor key={current.id} id={current.id} title={lyricsTitle} drafts={lyricDrafts}
          track={lyricsTrack} info={lyricsInfo} onAnalyze={updateTrack} onSaved={saveLyricsFlag} onDone={() => setModal("")} />
      </Modal>}
      {(modal === "new-list" || modal === "rename-list") && <Modal title={modal === "new-list" ? "New playlist" : "Rename playlist"} onClose={() => { if (!listSaving) setModal(""); }}>
        <form className="bulk-form" onSubmit={submitPlaylist}>
          {modal === "new-list" && playlistSeed && <p>{music.tracks[playlistSeed]?.tags?.title || trackIndex.get(playlistSeed)?.projectName || "The dropped song"} will be the first track.</p>}
          <label>Playlist name<input aria-label="Playlist name" value={listName} maxLength={100} required disabled={listSaving} onChange={event => setListName(event.target.value)} /></label>
          <button className="primary" disabled={listSaving}>{modal === "new-list" ? "Create playlist" : "Save name"}</button></form>
      </Modal>}
      {modal === "icons" && <Modal title="FL Library icons" onClose={() => setModal("")}><IconPicker icon={icon} onApply={choice => {
        setIcon(choice); setModal("");
      }} /></Modal>}
      {modal === "themes" && <Modal title="Themes" onClose={() => setModal("")}><ThemePicker theme={theme} onApply={choice => {
        setTheme(choice); setModal("");
      }} /></Modal>}
      {modal === "album" && albumTrack && <Modal title="Album desk" className="album-modal" onClose={() => setModal("")}>
        <AlbumDesk track={albumTrack} request={getJSON} cover={draftCovers[albumTrack.id]}
          onCover={cover => setDraftCover(albumTrack.id, cover)} onTags={() => { setModal(""); setTimeout(() => openTags(albumTrack), 0); }} />
      </Modal>}
      {modal === "shortcuts" && <Modal title="Keyboard shortcuts" onClose={() => setModal("")}>
        <div className="shortcut-list">{shortcutGroups.map(group => <section key={group.title}><h3>{group.title}</h3>
          <dl>{group.items.map(([key, label]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{label}</dd></div>)}</dl>
        </section>)}</div>
      </Modal>}
      {toast && <div className="toast" role="status">{toast}</div>}
    </Layout>
  );
}

createRoot(document.getElementById("root")).render(<App />);
