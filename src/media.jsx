import React, { useEffect, useRef, useState } from "react";
import { AudioLines, Download, History, ImagePlus, Keyboard, ListMusic, Maximize2, Pause, Play, Repeat, SkipBack, SkipForward, Sparkles, Tag, Volume2, VolumeX, X } from "lucide-react";
import { AlbumDisc } from "./album.jsx";
import { artworkUrl, playerTime, postMedia, trackTitle, useTrackInfo } from "./media_state.js";
import { ignoreShortcut } from "./keyboard.js";
import { AnalyzeButton, LikeButton, TagAutocomplete, TonalTags, TrackHistory, TrackSummary } from "./music_ui.jsx";

const TAGS = [
  ["title", "Title"], ["artist", "Artist"], ["album", "Album"], ["albumArtist", "Album artist"],
  ["genre", "Genre"], ["year", "Year"], ["track", "Track"], ["disc", "Disc"],
  ["bpm", "BPM"], ["initialKey", "Key"], ["composer", "Composer"], ["comment", "Comment"],
];

function Cover({ src, label }) {
  return <div className="art-preview">{src ? <img alt={label} src={src} /> : <AudioLines size={28} aria-hidden="true" />}</div>;
}

export function MusicPlayer({ track, queue, playRequest, request, cover, liveInfo, likes, history, tracks, metadata,
  onLike, onListen, onHistory, onHistoryPlay, canStepBack, canStepForward, followingQueue,
  onStep, onQueuePlay, onQueueRemove, onTags, onAlbumDesk, onShortcuts }) {
  const player = useRef(null);
  const handled = useRef(0);
  const [repeat, setRepeat] = useState(false);
  const [problem, setProblem] = useState("");
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [transport, setTransport] = useState(null);
  const [activity, setActivity] = useState("history");
  const activityMenu = useRef(null);
  const { info: originalInfo } = useTrackInfo(track, request);
  const info = liveInfo || originalInfo;
  const recorded = useRef("");
  const art = artworkUrl(track, info, cover);
  const title = trackTitle(track, info);
  const current = track?.id === transport?.id ? transport : null;
  const running = Boolean(current?.playing);
  const total = current?.length || track?.seconds || 0;
  const time = Math.min(current?.time || 0, total);
  const playbackOrder = followingQueue ? "queue" : "current results";

  function sync(event) {
    const audio = event.currentTarget;
    if (!audio.paused && !audio.ended && (event.type === "playing" || audio.currentTime > 0) && recorded.current !== track.id) {
      recorded.current = track.id;
      onListen(track, title);
    }
    setTransport({ id: track.id, length: Number.isFinite(audio.duration) ? audio.duration : 0,
      time: audio.currentTime, playing: !audio.paused && !audio.ended });
  }

  function start() {
    player.current?.play().catch(error => {
      if (error.name !== "AbortError") setProblem("Open the MP3 with the play button to start listening.");
    });
  }

  useEffect(() => {
    const audio = player.current;
    if (!audio) return;
    audio.volume = volume;
    audio.muted = muted;
  }, [volume, muted, track?.id]);
  useEffect(() => {
    setProblem("");
    recorded.current = "";
    if (playRequest === handled.current || !player.current) return;
    handled.current = playRequest;
    player.current.currentTime = 0;
    start();
  }, [track?.id, playRequest]);

  function togglePlayback() {
    if (!player.current) return;
    if (player.current.paused) { setProblem(""); start(); }
    else player.current.pause();
  }

  useEffect(() => {
    function handleShortcut(event) {
      const audio = player.current;
      if (!audio || ignoreShortcut(event)) return;
      const key = event.key.toLowerCase();
      if (key === "j" || key === "l") {
        if (Number.isFinite(audio.duration)) {
          event.preventDefault();
          audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + (key === "j" ? -5 : 5)));
        }
      } else if (!event.repeat) {
        if (key === "k" || (key === " " && !event.target?.closest?.("button, a, summary"))) {
          event.preventDefault(); togglePlayback();
        } else if (key === "[" || key === "]") {
          event.preventDefault(); onStep(key === "[" ? -1 : 1);
        } else if (key === "m") {
          event.preventDefault(); setMuted(value => !value);
        }
      }
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [onStep]);

  return <section className="music-player playback-dock" aria-label="Music player">
    <div className="dock-now-playing">
      <button className="dock-album dock-cover-button" onClick={() => onAlbumDesk(track)} disabled={!track} aria-label={`Open album desk for ${title}`}>
        <span className="dock-cover"><AlbumDisc src={art} playing={running} /></span>
      </button>
      <span className="dock-title"><button type="button" className="dock-track-title" onClick={() => onAlbumDesk(track)} disabled={!track} title={title}>{title}</button>
        {track && (info?.tags.artist || info?.tags.album || track.projectDateKey) ?
          <TrackSummary info={info} browse date={track.projectDateKey} dateLabel={track.projectDate} /> :
          <small>{track ? "Album desk" : "Choose a listening copy"}</small>}
      </span>
      <LikeButton audio={track} likes={likes} onLike={onLike} compact />
    </div>
    {track && <audio key={track.id} ref={player} src={`/api/audio/${track.id}`} preload="metadata" loop={repeat}
      onTimeUpdate={sync} onLoadedMetadata={sync} onDurationChange={sync} onPlaying={sync} onPlay={sync} onPause={sync}
      onEnded={event => { sync(event); onStep(1, false); }} onError={() => setProblem("This MP3 couldn’t be played.")} />}
    <div className="dock-transport">
      <div className="dock-buttons">
        <button className="icon-button" disabled={!canStepBack} onClick={() => onStep(-1)} aria-label="Previous MP3" title={`Previous track in ${playbackOrder}`}><SkipBack size={18} /></button>
        <button className="dock-play" disabled={!track} onClick={togglePlayback} aria-label={running ? "Pause MP3" : "Play current MP3"} title={running ? "Pause" : "Play"}>
          {running ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
        </button>
        <button className="icon-button" disabled={!canStepForward} onClick={() => onStep(1)} aria-label="Next MP3" title={`Next track in ${playbackOrder}`}><SkipForward size={18} /></button>
        <button className="icon-button repeat-control" onClick={() => setRepeat(value => !value)} aria-label="Repeat MP3"
          aria-pressed={repeat} title="Repeat track" disabled={!track}><Repeat size={16} /></button>
      </div>
      <div className="dock-progress"><span>{playerTime(time)}</span>
        <input type="range" min={0} max={total || 1} step={0.1} value={time} disabled={!track || !total} aria-label="Seek playback"
          aria-valuetext={`${playerTime(time)} of ${playerTime(total)}`} onChange={event => {
            if (!player.current) return;
            player.current.currentTime = Number(event.target.value);
            setTransport({ id: track.id, time: player.current.currentTime, length: total, playing: running });
          }} />
        <span>{playerTime(total)}</span></div>
    </div>
    <div className="dock-extras">
      <div className="dock-volume"><button className="icon-button" disabled={!track} onClick={() => setMuted(value => !value)} aria-label={muted ? "Unmute" : "Mute"}
        title={muted ? "Unmute" : "Mute"}>{muted || !volume ? <VolumeX size={17} /> : <Volume2 size={17} />}</button>
        <input type="range" min={0} max={1} step={0.01} value={muted ? 0 : volume} aria-label="Volume" aria-valuetext={`${Math.round((muted ? 0 : volume) * 100)}%`}
          disabled={!track} onChange={event => { setVolume(Number(event.target.value)); setMuted(false); }} /></div>
      <button className="icon-button dock-tags" disabled={!track} onClick={() => onTags(track)} title="Tag this MP3" aria-label="Tag this MP3"><Tag size={17} /></button>
      <button className="icon-button dock-shortcuts" onClick={onShortcuts} title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts"><Keyboard size={18} /></button>
      <details className="dock-queue" ref={activityMenu}><summary title="Listening history and queue" aria-label={`Listening history and queue, ${queue.length} queued`}>
        <ListMusic size={19} /><span>{queue.length}</span></summary>
        <div className="panel queue queue-popover">
          <div className="activity-tabs" role="group" aria-label="Playback activity">
            <button type="button" aria-pressed={activity === "history"} onClick={() => setActivity("history")}><History size={15} />History</button>
            <button type="button" aria-pressed={activity === "queue"} onClick={() => setActivity("queue")}><ListMusic size={15} />Queue <small>{queue.length}</small></button>
          </div>
          {activity === "history" ? <>
            <TrackHistory compact events={history.slice(0, 12)} tracks={tracks} meta={metadata} onPlay={onHistoryPlay} />
            <button className="text-button activity-all" onClick={() => { activityMenu.current.open = false; onHistory(); }}>View full history</button>
          </> : queue.length ? <ol aria-label="Listening queue">{queue.map(item => <li key={item.id}>
            <button className="queue-track" onClick={() => onQueuePlay(item)}>{item.name}</button>
            <button className="icon-button" aria-label={`Remove ${item.name} from queue`} onClick={() => onQueueRemove(item.id)}><X size={14} /></button>
          </li>)}</ol> : <p>Add a listening copy from a project to build your queue.</p>}
        </div>
      </details>
    </div>
    {problem && <p className="panel dock-problem error" role="alert">{problem}</p>}
  </section>;
}

export function Mp3Tagger({ track, request, cover, onCover: setCover, onAlbumDesk, liveInfo, metadata, onUpdate, onExpand, onLyrics }) {
  const { info: originalInfo, error } = useTrackInfo(track, request);
  const info = liveInfo || originalInfo;
  const [draft, setDraft] = useState(null);
  const [brief, setBrief] = useState("");
  const [includeText, setIncludeText] = useState(true);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(null);
  const [suggestion, setSuggestion] = useState(null);
  const tags = draft || info?.tags || {};
  const artUrl = artworkUrl(track, info, cover);

  useEffect(() => {
    if (saved && saved.cover !== cover) {
      setSaved(null);
      setMessage("");
    }
  }, [cover, saved]);

  function edit(name, value) {
    setDraft(current => ({ ...(current || info.tags), [name]: value }));
    setSaved(null);
  }

  async function run(action, task) {
    setBusy(action);
    setMessage("");
    setFailed(false);
    try {
      await task();
    } catch (err) {
      setFailed(true);
      setMessage(err.message);
    } finally {
      setBusy("");
    }
  }

  async function upload(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    await run("Importing artwork…", async () => {
      if (file.size > 10 * 1024 * 1024) throw new Error("Choose a cover image under 10 MB.");
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = () => reject(new Error("The artwork could not be read."));
        reader.readAsDataURL(file);
      });
      setCover(await postMedia(request, "import-cover", { image: data }));
      setSaved(null);
      setMessage("Artwork ready to preview.");
    });
  }

  function generate() {
    return run("Designing cover…", async () => {
      const next = await postMedia(request, "generate-cover", {
        brief, title: includeText ? (tags.title || track.projectName).slice(0, 125) : "",
        artist: includeText ? (tags.artist || "").slice(0, 100) : "",
      });
      setCover(next);
      setSaved(null);
      setMessage("AI cover draft ready.");
    });
  }

  function suggest() {
    return run("Drafting tags…", async () => {
      const result = await postMedia(request, "suggest-tags", { filename: track.name.slice(0, 220), tags, context: brief });
      const proposed = Object.entries(result.suggestions || {});
      setSuggestion(proposed.length ? result.suggestions : null);
      setMessage(proposed.length ? "" : "No changes suggested from the available details.");
    });
  }

  async function save(event) {
    event.preventDefault();
    await run("Saving tagged copy…", async () => {
      const changes = Object.fromEntries(Object.entries(tags).filter(([key, value]) => value !== info.tags[key]));
      const written = await postMedia(request, `tag/${track.id}`, { tags: changes, cover: cover?.id || cover || null });
      onUpdate(track.id, written.info);
      setDraft(null);
      setSaved({ ...written, cover });
      setMessage("Song updated in your library.");
    });
  }

  if (!track) return <div className="tag-editor"><p className="player-empty">Choose an MP3 in the player or in project details.</p></div>;
  if (!info) return <div className="tag-editor"><p className={error ? "error" : "player-empty"} role="status">{error || "Reading MP3 tags…"}</p></div>;
  const defaults = {
    title: [track.projectName, track.name.replace(/\.mp3$/i, "")], artist: [], album: [], albumArtist: [tags.artist],
    genre: ["Hip Hop", "House", "Electronic", "Afro House", "Techno", "Dance", "Rock", "Alternative", "Instrumental"],
    year: Array.from({ length: 31 }, (_, i) => String(new Date().getFullYear() - i)),
    track: Array.from({ length: 30 }, (_, i) => String(i + 1)), disc: ["1", "2", "3", "4"],
    bpm: [String(info.analysis?.bpm || ""), "90", "100", "110", "120", "124", "126", "128", "130", "140", "150", "160", "174"],
    initialKey: [info.analysis?.key, ...["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"].flatMap(note => [`${note} Major`, `${note} Minor`])],
    composer: [tags.artist], comment: [],
  };
  const suggestions = field => [...new Set([...defaults[field], ...Object.values(metadata).map(item => item.tags?.[field]),
    ...(["albumArtist", "composer"].includes(field) ? Object.values(metadata).map(item => item.tags?.artist) : [])].filter(Boolean))];
  return (
    <form className="tag-editor" onSubmit={save}>
      <div className="workbench-title"><Tag size={17} /><h2>MP3 tags</h2>
        {onExpand && <button type="button" className="icon-button editor-expand" aria-label="Open full-screen MP3 tags" title="Full-screen MP3 tags" onClick={onExpand}><Maximize2 size={16} /></button>}
      </div>
      <p className="tag-target" title={track.name}>{track.name}</p>
      {onLyrics && <button type="button" className="secondary" onClick={onLyrics}>{info.hasLyrics ? "Embedded lyrics" : "Open lyrics"}</button>}
      <div className="save-tags"><TonalTags info={info} /></div>
      <AnalyzeButton track={track} request={request} onResult={onUpdate} />
      <section className="artwork-editor" aria-label="Album art">
        <h3>Album art</h3>
        <div className="cover-controls">
          <Cover src={artUrl} label="Album artwork preview" />
          <div>
            <button type="button" className="secondary artwork-desk-button" onClick={() => onAlbumDesk(track, tags)} disabled={Boolean(busy)}>
              <ImagePlus size={14} /> Artwork styles</button>
            <label className="secondary file-input">Choose image<input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose cover image"
              onChange={upload} disabled={Boolean(busy)} /></label>
            {(cover || artUrl) && <div className="cover-actions">
              {cover && <button type="button" className="text-button" onClick={() => { setCover(null); setSaved(null); }} disabled={Boolean(busy)}>Reset cover</button>}
              {artUrl && <button type="button" className="text-button" onClick={() => { setCover("remove"); setSaved(null); }} disabled={Boolean(busy)}>Remove cover</button>}
            </div>}
          </div>
        </div>
      </section>
      <details className="ai-tools"><summary><Sparkles size={16} />AI cover and tags</summary>
        <label>Creative brief or tagging notes<textarea rows={3} maxLength={600} value={brief}
          placeholder="Warm analog artwork, midnight blues and orange…" onChange={e => setBrief(e.target.value)} /></label>
        <label className="include-title"><input type="checkbox" checked={includeText} onChange={e => setIncludeText(e.target.checked)} />Include title and artist</label>
        <div className="ai-actions"><button type="button" className="secondary" onClick={generate} disabled={!brief.trim() || Boolean(busy)}>Generate cover</button>
          <button type="button" className="secondary" onClick={suggest} disabled={Boolean(busy)}>Suggest tags</button></div>
        {suggestion && <div className="ai-suggestions"><dl>{Object.entries(suggestion).map(([field, value]) =>
          <div key={field}><dt>{TAGS.find(([key]) => key === field)?.[1]}</dt><dd>{value}</dd></div>)}</dl>
          <button type="button" className="text-button" onClick={() => {
            setDraft(current => ({ ...(current || info.tags), ...suggestion })); setSuggestion(null); setSaved(null);
          }}>Apply suggested tags</button></div>}
      </details>
      <div className="tag-fields">{TAGS.map(([name, label]) => <TagAutocomplete key={name} label={label} value={tags[name] || ""}
        options={suggestions(name)} multiline={name === "comment"} onChange={value => edit(name, value)} />)}</div>
      <button className="primary" type="submit" disabled={Boolean(busy)}>{busy || "Save tags to library"}</button>
      {message && <span className={failed ? "feedback error" : "feedback"} aria-live="polite">{message}</span>}
      {saved && <a className="secondary" href={saved.download}><Download size={16} />Download tagged MP3</a>}
    </form>
  );
}
