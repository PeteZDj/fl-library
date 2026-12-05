import React, { useMemo, useState } from "react";
import { ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, FileAudio, FolderOpen, HardDrive, Play, Search } from "lucide-react";
import { getJSON } from "./api.js";
import { creativeDate, dateKey, dateText, parsedDay } from "./beat_dates.js";
import { projectKey } from "./keyboard.js";

const formatNumber = new Intl.NumberFormat("en-GB");
const longDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "UTC" });
const monthName = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const shiftMonth = (key, offset) => {
  const [year, month] = key.slice(0, 7).split("-").map(Number);
  return dateKey(new Date(Date.UTC(year, month - 1 + offset, 1))).slice(0, 7);
};

export function ExplorerButton({ path, compact = false }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [failed, setFailed] = useState(false);
  async function open() {
    setBusy(true);
    setStatus("");
    try {
      await getJSON("/api/explorer", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path }),
      });
      setFailed(false);
      setStatus("Opened in Explorer");
    } catch (err) {
      setFailed(true);
      setStatus(err.message);
    } finally {
      setBusy(false);
    }
  }
  return <span className="explorer-action">
    <button type="button" className={compact ? "icon-button" : "secondary"} onClick={open} disabled={busy}
      title="Open in Explorer" aria-label={`Open in Explorer: ${path}`}><FolderOpen size={15} />{!compact && "Explorer"}</button>
    {status && <span className={failed ? "explorer-status error" : "sr-only"} role="status">{status}</span>}
  </span>;
}

function FolderSummary({ title, row, onBrowse, bytes }) {
  if (!row) return null;
  return <article className="panel location-summary">
    <span className="location-symbol"><FolderOpen size={19} /></span>
    <div><h2>{title}</h2><strong title={row.path}>{row.path}</strong>
      <p>{formatNumber.format(row.ids.length)} distinct saves · {bytes(row.bytes)} of FLP data</p></div>
    <div className="location-actions"><ExplorerButton path={row.path} />
      <button className="text-button" onClick={() => onBrowse(row)} aria-label={`Browse saves in ${row.path}`}>View saves <ArrowUpRight size={15} /></button></div>
  </article>;
}

export function LocationsWorkspace({ locations, bytes, onBrowse }) {
  const [scope, setScope] = useState("roots");
  const [sort, setSort] = useState("bytes");
  const [query, setQuery] = useState("");
  const [drive, setDrive] = useState("");
  const [limit, setLimit] = useState(30);
  const ranked = useMemo(() => [...(locations.roots || [])].sort((a, b) => b.bytes - a.bytes), [locations]);
  const tied = ranked.length >= 2 && ranked[0].bytes === ranked[1].bytes;
  const drives = useMemo(() => [...(locations.drives || [])].sort((a, b) => a.path.localeCompare(b.path)), [locations]);
  const totals = useMemo(() => (locations[scope] || []).filter(row =>
    row.path.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) && (!drive || row.path.startsWith(drive)))
    .sort((a, b) => sort === "name" ? a.path.localeCompare(b.path) : sort === "saves" ? b.ids.length - a.ids.length : b[sort] - a[sort]),
  [locations, query, scope, sort, drive]);
  return <section className="locations-workspace" aria-label="Project locations workspace">
    <div className="location-summaries">
      <FolderSummary title="Default project folder" row={locations.default} bytes={bytes} onBrowse={onBrowse} />
      <FolderSummary title="Largest project root" row={ranked[0]} bytes={bytes} onBrowse={onBrowse} />
      <FolderSummary title={tied ? "Joint-largest project root" : "Second-largest project root"} row={ranked[1]} bytes={bytes} onBrowse={onBrowse} />
    </div>
    <div className="panel locations-panel">
      <div className="workspace-tools">
        <div><h2>Inventory by location</h2><p>FLP size counts each file placement, including members of ZIPs.</p></div>
        <div className="view-picker" aria-label="Location grouping" role="group">
          {[["roots", "Project roots"], ["folders", "Exact folders"], ["drives", "Drives"]].map(([id, label]) => <button key={id}
            aria-pressed={scope === id} onClick={() => { setScope(id); setLimit(30); }}>{label}</button>)}
        </div>
      </div>
      <div className="location-filters">
        <label className="search"><Search size={18} /><input aria-label="Search project locations" value={query} placeholder="Find a folder or drive…"
          onChange={e => { setQuery(e.target.value); setLimit(30); }} /></label>
        <select aria-label="Filter locations by drive" value={drive} onChange={e => { setDrive(e.target.value); setLimit(30); }}>
          <option value="">All drives</option>{drives.map(row => <option key={row.path} value={row.path}>{row.path}</option>)}
        </select>
        <select aria-label="Sort locations" value={sort} onChange={e => { setSort(e.target.value); setLimit(30); }}>
          <option value="bytes">Largest FLP size</option><option value="saves">Most distinct saves</option>
          <option value="files">Most file placements</option><option value="name">Path A to Z</option>
        </select>
      </div>
      <div className="location-list" aria-label="Matching locations">
        {totals.slice(0, limit).map(row => <article key={row.path} className="location-row">
          <span className="location-symbol">{scope === "drives" ? <HardDrive size={17} /> : <FolderOpen size={17} />}</span>
          <div className="location-info"><strong title={row.path}>{row.path}</strong><small>
            {formatNumber.format(row.ids.length)} distinct · {formatNumber.format(row.files)} {row.files === 1 ? "placement" : "placements"} · {bytes(row.bytes)}
            {row.archives > 0 && ` · ${row.archives} ${row.archives === 1 ? "ZIP" : "ZIPs"}`}</small></div>
          <div className="location-actions"><ExplorerButton path={row.path} />
            <button className="text-button" onClick={() => onBrowse(row)} aria-label={`Browse saves in ${row.path}`}>View saves <ArrowUpRight size={15} /></button></div>
        </article>)}
        {!totals.length && <p className="empty">No locations match these filters.</p>}
      </div>
      <div className="pagination"><span>{formatNumber.format(Math.min(totals.length, limit))} of {formatNumber.format(totals.length)} locations</span>
        {totals.length > limit && <button className="text-button" onClick={() => setLimit(count => count + 30)}>Show more locations</button>}
      </div>
    </div>
  </section>;
}

function Month({ month, days, selected, onDay }) {
  const first = parsedDay(`${month}-01`);
  const offset = (first.getUTCDay() + 6) % 7;
  const length = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const boxes = Array.from({ length: 42 }, (_, index) => index - offset + 1);
  return <article className="panel calendar-month">
    <h2>{monthName.format(first)}</h2>
    <div className="calendar-grid">
      {weekdays.map(day => <span key={day} className="calendar-weekday">{day}</span>)}
      {boxes.map(day => {
        if (day < 1 || day > length) return <span key={day} className="calendar-blank" />;
        const key = `${month}-${String(day).padStart(2, "0")}`;
        const amount = days.get(key)?.length || 0;
        return <button key={day} className={`calendar-day${amount ? " creative-day" : ""}`} aria-pressed={selected === key}
          aria-label={`${longDate.format(parsedDay(key))}, ${amount} ${amount === 1 ? "save" : "saves"}`} onClick={() => onDay(key)}>
          <span>{day}</span>{amount > 0 && <small>{amount}</small>}
        </button>;
      })}
    </div>
  </article>;
}

export function CalendarWorkspace({ projects, onSelect, onBrowse, onPlay, onAudition, nameFor, duration }) {
  const [includeFileDates, setIncludeFileDates] = useState(false);
  const [period, setPeriod] = useState("");
  const [choice, setChoice] = useState("");
  const days = useMemo(() => {
    const index = new Map();
    for (const project of projects) {
      const date = creativeDate(project, includeFileDates);
      if (!date) continue;
      if (!index.has(date)) index.set(date, []);
      index.get(date).push(project);
    }
    return index;
  }, [projects, includeFileDates]);
  const allDates = useMemo(() => [...days.keys()].sort(), [days]);
  const newest = allDates.at(-1) || dateKey(new Date());
  const selected = choice || newest;
  const start = period || shiftMonth(newest, -2);
  const months = [start, shiftMonth(start, 1), shiftMonth(start, 2)];
  const previous = allDates.findLast(date => date < selected);
  const next = allDates.find(date => date > selected);
  const dayProjects = days.get(selected) || [];

  function pickDay(date) {
    setChoice(date);
    if (!months.includes(date.slice(0, 7))) setPeriod(shiftMonth(date, -1));
  }

  return <section className="calendar-workspace" aria-label="Beat calendar">
    <div className="panel calendar-toolbar">
      <div className="calendar-range">
        <button className="icon-button" aria-label="Previous three months" onClick={() => setPeriod(shiftMonth(start, -3))}><ChevronLeft size={19} /></button>
        <label><CalendarDays size={17} /><input type="month" aria-label="First visible month" value={start}
          onChange={e => { if (e.target.value) setPeriod(e.target.value); }} /></label>
        <button className="icon-button" aria-label="Next three months" onClick={() => setPeriod(shiftMonth(start, 3))}><ChevronRight size={19} /></button>
      </div>
      <label className="calendar-source"><input type="checkbox" checked={includeFileDates} onChange={e => {
        setIncludeFileDates(e.target.checked); setPeriod(""); setChoice("");
      }} /> Include modified-date estimates</label>
    </div>
    <div className="calendar-months">{months.map(month => <Month key={month} month={month} days={days} selected={selected} onDay={pickDay} />)}</div>
    <section className="panel creative-saves" aria-label="Saves on the selected day">
      <div className="workspace-tools"><div><h2>{longDate.format(parsedDay(selected))}</h2>
        <p>{formatNumber.format(dayProjects.length)} {dayProjects.length === 1 ? "save" : "saves"} · {formatNumber.format(allDates.length)} creative days total</p></div>
        <div className="creative-jumps">
          <button className="secondary" disabled={!previous} onClick={() => pickDay(previous)}><ChevronLeft size={15} /> Previous creative day</button>
          <button className="secondary" disabled={!next} onClick={() => pickDay(next)}>Next creative day <ChevronRight size={15} /></button>
        </div>
      </div>
      {dayProjects.length ? <>
        <div className="creative-list">{dayProjects.map(project => <div key={project.id} className="creative-row">
          <button className="creative-project library-entry" onClick={() => onSelect(project)} onDoubleClick={() => onAudition(project)}
            onKeyDown={event => projectKey(event, project, onAudition)} aria-keyshortcuts="Enter ArrowUp ArrowDown">
            <FileAudio size={17} /><strong>{nameFor(project)}</strong></button>
          <span className="tag neutral">{creativeDate(project) ? "Filename date" : "Modified estimate"}</span>
          {project.audio[0] && <button className="text-button" aria-label={`Play MP3 for ${nameFor(project)}`}
            onClick={() => onPlay(project)}><Play size={15} />{duration(project.audio[0].seconds)}</button>}
        </div>)}</div>
        <button className="text-button" onClick={() => onBrowse({ ids: dayProjects.map(project => project.id), path: `Creative day · ${dateText(selected)}` })}>View these saves in Projects <ArrowUpRight size={15} /></button>
      </> : <p className="calendar-empty">No saves on this date. Choose a marked day or jump to the next creative day.</p>}
    </section>
  </section>;
}
