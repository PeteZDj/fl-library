import React, { useState } from "react";
import { ArrowLeft, CalendarDays, Disc3, Tag, UserRound } from "lucide-react";
import { creativeDate } from "./beat_dates.js";

const categories = {
  artist: ["Artists", "Artist", UserRound],
  album: ["Albums", "Album", Disc3],
  tag: ["Tags", "Tag", Tag],
  date: ["Dates", "Date", CalendarDays],
};
const comparable = value => (value || "").trim().toLocaleLowerCase();
const entryKey = (name, owner = "") => JSON.stringify([comparable(name), comparable(owner)]);
const dateDisplay = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });

export function albumOwner(tags) {
  return tags?.albumArtist?.trim() || tags?.artist?.trim() || "";
}

export function projectDates(project) {
  return [...new Set([creativeDate(project), project.created, project.modified]
    .map(date => date?.slice(0, 10)).filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date || "")))];
}

export function readBrowseRoute(hash) {
  const match = hash.match(/^#browse(?:\/(artist|album|tag|date))?(?:\?(.*))?$/);
  if (!match) return null;
  const params = new URLSearchParams(match[2]);
  return { kind: match[1] || "artist", name: params.get("name") || "", owner: params.get("owner") || "" };
}

function browseUrl(kind, name, owner) {
  const params = new URLSearchParams();
  if (name) params.set("name", name);
  if (owner) params.set("owner", owner);
  return `#browse/${kind}${params.size ? `?${params}` : ""}`;
}

export function BrowseLink({ kind, name, owner, children, className = "browse-link" }) {
  if (!name?.trim()) return children || null;
  return <a href={browseUrl(kind, name, owner)} className={className}
    title={`${categories[kind][1]} · ${children || name}`}>{children || name}</a>;
}

export function buildBrowseIndex(projects, annotations, tracks, lyricProjects) {
  const index = Object.fromEntries(Object.keys(categories).map(kind => [kind, new Map()]));
  function add(kind, name, project, audio, owner = "") {
    name = name?.trim();
    if (!name) return;
    const key = entryKey(name, owner);
    const groups = index[kind];
    if (!groups.has(key)) groups.set(key, { kind, name, owner, projects: new Map(), audio: new Set(), cover: null });
    const group = groups.get(key);
    if (!group.projects.has(project.id)) group.projects.set(project.id, new Set());
    if (audio) {
      group.projects.get(project.id).add(audio.id);
      group.audio.add(audio.id);
      const info = tracks[audio.id];
      if (!group.cover && info?.cover) group.cover = `/api/media/original-cover/${audio.id}?v=${encodeURIComponent(info.revision || "")}`;
    }
  }

  for (const project of projects) {
    for (const tag of annotations[project.id]?.tags || []) add("tag", tag, project);
    for (const date of projectDates(project)) add("date", date, project);
    if (lyricProjects.has(project.id) || project.audio.some(audio => tracks[audio.id]?.hasLyrics)) add("tag", "Lyrics", project);
    for (const audio of project.audio) {
      const tags = tracks[audio.id]?.tags;
      if (!tags) continue;
      add("artist", tags.artist, project, audio);
      if (comparable(tags.albumArtist) !== comparable(tags.artist)) add("artist", tags.albumArtist, project, audio);
      add("album", tags.album, project, audio, albumOwner(tags));
      for (const genre of (tags.genre || "").split(/[,;\/]+/)) add("tag", genre, project);
    }
  }
  return index;
}

export function browseEntry(index, route) {
  return route?.name ? index[route.kind].get(entryKey(route.name, route.owner)) : null;
}

function label(entry) {
  return entry.kind === "date" ? dateDisplay.format(new Date(`${entry.name}T00:00:00Z`)) : entry.name;
}

function countText(count, unit) {
  return `${count.toLocaleString()} ${unit}${count === 1 ? "" : "s"}`;
}

export function BrowseDirectory({ index, kind }) {
  const [query, setQuery] = useState("");
  const entries = [...index[kind].values()].filter(entry => comparable(`${entry.name} ${entry.owner}`).includes(comparable(query)))
    .sort((a, b) => kind === "date" ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name));
  const [title, singular, Icon] = categories[kind];
  return <section className="panel browse-directory" aria-label={title}>
    <nav aria-label="Browse categories">{Object.entries(categories).map(([id, [name]]) => <a key={id} href={browseUrl(id)}
      className={kind === id ? "selected" : ""} aria-current={kind === id ? "page" : undefined}>{name}</a>)}</nav>
    <label className="search"><input aria-label={`Find ${title.toLowerCase()}`} value={query}
      placeholder={`Find ${title.toLowerCase()}…`} onChange={event => setQuery(event.target.value)} /></label>
    <div className="browse-directory-grid">
      {entries.map(entry => <a className="browse-directory-card" key={entryKey(entry.name, entry.owner)}
        href={browseUrl(kind, entry.name, entry.owner)}>
        <span className="browse-art">{entry.cover ? <img src={entry.cover} alt="" loading="lazy" /> : <Icon size={21} />}</span>
        <span><strong>{label(entry)}</strong><small>{[entry.owner, countText(entry.projects.size, "save")].filter(Boolean).join(" · ")}</small></span>
      </a>)}
      {!entries.length && <p className="empty">No {singular.toLowerCase()} entries found.</p>}
    </div>
  </section>;
}

export function BrowseProfile({ entry, route, index }) {
  const [category, type, Icon] = categories[route.kind];
  if (!entry) return <section className="panel browse-profile"><a className="browse-link" href={browseUrl(route.kind)}><ArrowLeft size={15} />{category}</a>
    <p>No current library entries match {route.name}.</p></section>;
  const relatedKind = entry.kind === "album" ? "artist" : "album";
  const related = ["artist", "album"].includes(entry.kind) ? [...index[relatedKind].values()]
    .filter(item => [...item.audio].some(id => entry.audio.has(id))).slice(0, 24) : [];
  return <section className="panel browse-profile" aria-label={`${type} information`}>
    <a href={browseUrl(entry.kind)} className="browse-link"><ArrowLeft size={15} />{category}</a>
    <div className="browse-profile-main">
      <span className="browse-art">{entry.cover ? <img src={entry.cover} alt="" /> : <Icon size={31} />}</span>
      <div><h2>{label(entry)}</h2><p>{[type, countText(entry.projects.size, "save"), entry.audio.size ? countText(entry.audio.size, "track") : ""].filter(Boolean).join(" · ")}</p>
        {entry.owner && <BrowseLink kind="artist" name={entry.owner} />}</div>
    </div>
    {related.length > 0 && <div className="browse-related" aria-label={categories[relatedKind][0]}>{related.map(item =>
      <BrowseLink key={entryKey(item.name, item.owner)} kind={relatedKind} name={item.name} owner={item.owner} className="tag browse-tag" />)}</div>}
  </section>;
}
