import React, { useEffect, useState } from "react";
import { AudioLines, ChevronDown, Heart, History, ListMusic, Play, Plus, ScanLine } from "lucide-react";
import { getJSON } from "./api.js";
import { albumOwner, BrowseLink } from "./catalog_browse.jsx";

export const blankMusic = { tracks: {}, likes: [], history: [], playlists: [], renders: {} };
export const trackDragType = "application/x-fl-library-track";

export function dragTrack(event, audio) {
  if (!audio) return;
  event.dataTransfer.setData(trackDragType, audio.id);
  event.dataTransfer.effectAllowed = "copy";
}

export function TrackSummary({ info, browse = false, date, dateLabel }) {
  const tags = info?.tags;
  const parts = [
    tags?.artist && <BrowseLink key="artist" kind="artist" name={tags.artist} />,
    tags?.album && <BrowseLink key="album" kind="album" name={tags.album} owner={albumOwner(tags)} />,
    date && <BrowseLink key="date" kind="date" name={date}>{dateLabel}</BrowseLink>,
  ].filter(Boolean);
  const text = [tags?.artist, tags?.album, dateLabel].filter(Boolean).join(" · ");
  if (!text) return null;
  return <small className="row-album" title={text}>{browse ?
    parts.map((part, index) => <React.Fragment key={part.key}>{index > 0 && " · "}{part}</React.Fragment>) : text}</small>;
}

export function TonalTags({ info }) {
  if (!info) return null;
  const { tags, tonal, analysis } = info;
  const key = tonal?.key ? tonal : analysis || {};
  const bpm = tags?.bpm || analysis?.bpm;
  return <>{bpm && <span className="tag day-tag" title={tags?.bpm ? "Embedded BPM tag" : "Estimated tempo"}>{bpm} BPM</span>}
    {key.key && <span className="tag version-tag" title={tonal?.key ? "Embedded musical key" : "Estimated musical key"}>{key.key}</span>}
    {key.camelot && <span className="tag amber" title="Camelot">{key.camelot}</span>}
    {key.openKey && <span className="tag location-tag" title="Open Key">{key.openKey}</span>}</>;
}

export function LikeButton({ audio, likes, onLike, compact = false }) {
  if (!audio) return null;
  const liked = likes.includes(audio.id);
  return <button type="button" className={compact ? "icon-button heart-button" : "secondary heart-button"} aria-pressed={liked}
    title={liked ? "Unlike song" : "Like song"} aria-label={liked ? "Unlike song" : "Like song"}
    onClick={() => onLike(audio.id, !liked)}><Heart size={16} fill={liked ? "currentColor" : "none"} />{!compact && (liked ? "Liked" : "Like")}</button>;
}

export function PlaylistNav({ music, view, playlistId, onView, onPlaylist, onCreate, onAdd }) {
  const [over, setOver] = useState("");
  function accept(event, target) {
    if (!event.dataTransfer.types.includes(trackDragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setOver(target);
  }
  function receive(event, callback) {
    if (!event.dataTransfer.types.includes(trackDragType)) return;
    event.preventDefault();
    setOver("");
    const id = event.dataTransfer.getData(trackDragType);
    if (id) callback(id);
  }
  return <section className="playlist-nav" aria-label="Listening library">
    <button className={`nav-button${view === "liked" ? " selected" : ""}`} onClick={() => onView("liked")}><Heart size={17} /><span>Liked songs</span><small>{music.likes.length}</small></button>
    <button className={`nav-button${view === "history" ? " selected" : ""}`} onClick={() => onView("history")}><History size={17} /><span>Listening history</span></button>
    <div className="playlist-nav-head"><span>Playlists</span><button className="icon-button" title="New playlist" aria-label="New playlist" onClick={() => onCreate()}><Plus size={16} /></button></div>
    {!music.playlists.length && <button type="button" className={`playlist-empty-drop${over === "new" ? " drag-over" : ""}`}
      onClick={() => onCreate()} onDragOver={event => accept(event, "new")} onDragLeave={() => setOver("")}
      onDrop={event => receive(event, onCreate)}><Plus size={14} />Drop to create a playlist</button>}
    {music.playlists.map(list => <button key={list.id} className={`nav-button playlist-target${view === "playlist" && playlistId === list.id ? " selected" : ""}${over === list.id ? " drag-over" : ""}`}
      onClick={() => onPlaylist(list.id)} onDragOver={event => accept(event, list.id)}
      onDragLeave={() => setOver("")} onDrop={event => receive(event, id => onAdd(list.id, id))}>
      <ListMusic size={17} /><span>{list.name}</span><small>{list.tracks.length}</small></button>)}
  </section>;
}

export function TrackHistory({ events, tracks, meta, onPlay, compact = false }) {
  const times = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
  return <section className={`${compact ? "history-compact" : "panel"} history-view`} aria-label="Listening history">
    {events.length ? events.map((event, index) => {
      const track = tracks.get(event.id) || (event.label ? { id: event.id, name: event.label, projectName: event.label } : null);
      const info = meta[event.id];
      return <div className="history-row" key={`${event.played}-${event.id}-${index}`}>
        <div><strong>{info?.tags?.title || event.label || track?.projectName || "Previously heard track"}</strong><TrackSummary info={info} /></div>
        <time dateTime={event.played}>{times.format(new Date(event.played))}</time>
        {track && <button className="icon-button" title="Replay" aria-label="Replay track" onClick={() => onPlay(track)}><Play size={17} /></button>}
      </div>;
    }) : <p className="empty">Tracks appear here after playback starts.</p>}
  </section>;
}

export function TagAutocomplete({ label, value, options, onChange, multiline }) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(-1);
  const visible = options.filter(item => item.toLocaleLowerCase().includes(value.trim().toLocaleLowerCase()) && item !== value).slice(0, 12);
  const picks = visible.length ? visible : options.filter(item => item !== value).slice(0, 12);
  const select = option => { onChange(option); setOpen(false); setChoice(-1); };
  function keydown(event) {
    if (event.key === "Escape") { setOpen(false); setChoice(-1); }
    if (event.key === "ArrowDown" && picks.length) { event.preventDefault(); setOpen(true); setChoice(index => (index + 1) % picks.length); }
    if (event.key === "ArrowUp" && open && picks.length) { event.preventDefault(); setChoice(index => (index + picks.length - 1) % picks.length); }
    if (event.key === "Enter" && open && choice >= 0 && picks[choice]) { event.preventDefault(); select(picks[choice]); }
  }
  const props = { value, "aria-label": label, onKeyDown: keydown,
    onChange: event => { onChange(event.target.value); setOpen(true); setChoice(-1); } };
  return <div className={`tag-complete${multiline ? " wide" : ""}`} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <span className="tag-field-label">{label}</span>
    <div className="tag-complete-control">{multiline ? <textarea {...props} maxLength={1200} rows={2} /> : <input {...props} maxLength={200} />}
      <button className="icon-button" type="button" aria-label={`Show ${label.toLowerCase()} suggestions`} aria-expanded={open}
        onClick={() => { setOpen(value => !value); setChoice(-1); }}><ChevronDown size={14} /></button></div>
    {open && <div className="tag-options" aria-label={`${label} suggestions`}>
      {picks.length ? picks.map((option, index) => <button type="button" key={option} className={choice === index ? "marked" : ""}
        onClick={() => select(option)}>{option}</button>) : <small>Type to enter a new value.</small>}
    </div>}
  </div>;
}

export function PreviewTools({ project, onPlay, onRefresh }) {
  const [clips, setClips] = useState(null);
  const [message, setMessage] = useState("");
  const [running, setRunning] = useState(false);
  useEffect(() => {
    if (!running) return;
    let alive = true;
    const timer = setInterval(async () => {
      try {
        const result = await getJSON(`/api/render/${project.id}`);
        if (!alive || !["complete", "failed"].includes(result.state)) return;
        setRunning(false);
        setMessage(result.state === "complete" ? "MP3 render ready." : result.error);
        if (result.state === "complete") onRefresh();
      } catch (error) { if (alive) { setRunning(false); setMessage(error.message); } }
    }, 1800);
    return () => { alive = false; clearInterval(timer); };
  }, [running, project.id, onRefresh]);
  async function findClips() {
    try { setClips(await getJSON(`/api/samples/${project.id}`)); }
    catch (error) { setMessage(error.message); }
  }
  async function render() {
    try {
      await getJSON("/api/render", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({id: project.id})});
      setRunning(true); setMessage("Rendering in FL Studio…");
    } catch (error) { setMessage(error.message); }
  }
  return <section className="preview-tools" aria-label="Project audio previews">
    <div className="listen-actions">
      {!project.audio.length && <button className="secondary" disabled={running} onClick={render}><AudioLines size={15} />Render MP3</button>}
      {(project.nearbyAudioCount > 0 || project.sampleMp3?.length > 0) && <button className="secondary" onClick={findClips}><Play size={14} />Find source MP3s</button>}
    </div>
    {message && <p className="project-extra" role="status">{message}</p>}
    {clips && (clips.length ? <ul className="related-saves">{clips.map(clip => <li key={clip.id}>
      <button className="text-button" title={clip.source} onClick={() => onPlay(clip)}><Play size={14} />{clip.name}</button></li>)}</ul> : <p className="project-extra">No source MP3 paths are currently available.</p>)}
  </section>;
}

export function AnalyzeButton({ track, request, onResult }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function scan() {
    setBusy(true); setMessage("");
    try {
      const result = await request(`/api/media/analyze/${track.id}`, {method: "POST", headers: {"Content-Type": "application/json"}, body: "{}"});
      onResult(track.id, result); setMessage("Tempo and key analysis saved.");
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  return <div className="analyze-track"><button type="button" className="secondary" onClick={scan} disabled={busy}><ScanLine size={15} />{busy ? "Analyzing audio…" : "Scan BPM and key"}</button>
    {message && <p className="project-extra" role="status">{message}</p>}</div>;
}

export function ScanForm({ onComplete }) {
  const [drives, setDrives] = useState([]);
  const [roots, setRoots] = useState("");
  const [archives, setArchives] = useState(true);
  const [job, setJob] = useState({state:"idle"});
  useEffect(() => { getJSON("/api/scan-roots").then(setDrives).catch(() => {}); getJSON("/api/scan").then(setJob).catch(() => {}); }, []);
  useEffect(() => {
    if (job.state !== "scanning") return;
    let alive = true;
    const timer = setInterval(async () => {
      try {
        const result = await getJSON("/api/scan");
        if (!alive) return;
        setJob(result);
        if (result.state === "complete") onComplete();
      } catch (error) { if (alive) setJob({state:"failed", error:error.message}); }
    }, 1800);
    return () => { alive = false; clearInterval(timer); };
  }, [job.state, onComplete]);
  async function scan(event) {
    event.preventDefault();
    try { setJob(await getJSON("/api/scan", {method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({roots:roots.split(/\r?\n/).map(item => item.trim()).filter(Boolean), archives})})); }
    catch (error) { setJob({state:"failed",error:error.message}); }
  }
  return <form className="scan-form" onSubmit={scan}>
    <p className="modal-lede">Scan available drives or enter specific folders. The app finds FLP saves, exact copies, and same-name MP3s. It updates the local catalog and creates an Excel inventory.</p>
    <label>Folders to scan<textarea rows={3} placeholder="Leave blank to scan available drives" value={roots} onChange={event => setRoots(event.target.value)} disabled={job.state === "scanning"} /></label>
    {drives.length > 0 && <p className="project-extra">Available drives · {drives.join(" · ")}</p>}
    <label className="scan-check"><input type="checkbox" checked={archives} onChange={event => setArchives(event.target.checked)} disabled={job.state === "scanning"} />Check ZIP packages</label>
    <button className="primary" disabled={job.state === "scanning"}><ScanLine size={16} />{job.state === "scanning" ? `Scanning ${job.completed}/${job.roots} roots` : "Start scan"}</button>
    {job.state === "complete" && <p role="status">{job.projects} distinct saves · {job.placements} locations</p>}
    {job.state === "complete" && <a className="secondary" href="/api/inventory-workbook" download="FL Studio inventory.xlsx">Download Excel inventory</a>}
    {job.error && <p className="error" role="alert">{job.error}</p>}
  </form>;
}
