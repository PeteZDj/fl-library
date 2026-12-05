import React, { useEffect, useState } from "react";
import { Disc3, ImagePlus, Sparkles, Tag } from "lucide-react";
import { artworkUrl, playerTime, postMedia, trackTitle, useTrackInfo } from "./media_state.js";

export function AlbumDisc({ src, playing }) {
  return <span className={`album-disc${playing ? " spinning" : ""}`} aria-hidden="true">
    <span className="disc-label">{src ? <img alt="" src={src} /> : <b>FL</b>}</span><i />
  </span>;
}

export function AlbumDesk({ track, request, cover, onCover, onTags }) {
  const { info, error } = useTrackInfo(track, request);
  const [catalog, setCatalog] = useState(null);
  const [catalogError, setCatalogError] = useState("");
  const [style, setStyle] = useState("minimal");
  const [palette, setPalette] = useState("");
  const [brief, setBrief] = useState("");
  const [includeText, setIncludeText] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [ai, setAi] = useState(false);
  const title = track?.tagDraft?.title || trackTitle(track, info);
  const artist = track?.tagDraft?.artist ?? info?.tags.artist;
  const art = artworkUrl(track, info, cover);
  const selectedStyle = catalog?.styles.find(item => item.id === style);
  const activePalette = palette || selectedStyle?.palette;
  const swatches = catalog?.palettes.find(item => item.id === activePalette)?.colors;

  useEffect(() => {
    let current = true;
    request("/api/media/styles").then(value => { if (current) setCatalog(value); })
      .catch(reason => { if (current) setCatalogError(reason.message); });
    return () => { current = false; };
  }, [request]);

  function changeMode(value) {
    setAi(value);
    setStyle(current => current || (value ? "" : "minimal"));
  }

  async function generate(event) {
    event.preventDefault();
    setBusy(true);
    setFailed(false);
    setMessage("");
    try {
      const result = await postMedia(request, ai ? "generate-cover" : "create-template", {
        style, palette, brief, title: includeText ? title.slice(0, 125) : "",
        artist: includeText ? (artist || "").slice(0, 100) : "",
      });
      onCover(result);
      setMessage("Cover draft ready. Open MP3 tags to save it on a copy.");
    } catch (reason) {
      setFailed(true);
      setMessage(reason.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="album-desk">
    <section className="album-display" aria-label="Album artwork and track name">
      <div className="album-scene">
        <AlbumDisc src={art} />
        <div className="album-sleeve">
          {art ? <img src={art} alt={`Cover for ${title}`} /> : <div className="blank-sleeve"><b>FL</b><span>{title}</span></div>}
        </div>
      </div>
      <div className="album-info">
        <div className="album-time"><Disc3 size={14} /> MP3 <span /> {playerTime(track?.seconds)}</div>
        <h3>{title}</h3>
        {(artist || info?.tags.album) && <p>{[artist, info?.tags.album].filter(Boolean).join(" · ")}</p>}
        {cover?.style && <p>{catalog?.styles.find(item => item.id === cover.style)?.name || "Cover draft"}</p>}
        {error && <p className="error" role="status">{error}</p>}
        <button className="secondary album-tag" onClick={onTags}><Tag size={15} /> Open MP3 tags</button>
      </div>
    </section>
    <form className="cover-studio" onSubmit={generate}>
      <div className="cover-studio-head"><h3>Artwork styles</h3>
        <div className="view-picker" role="group" aria-label="Artwork creation mode">
          <button type="button" aria-pressed={!ai} onClick={() => changeMode(false)} disabled={busy}>Templates</button>
          <button type="button" aria-pressed={ai} onClick={() => changeMode(true)} disabled={busy}><Sparkles size={14} /> Local AI</button>
        </div>
      </div>
      {catalog ? <>
        <div className="cover-style-grid" role="radiogroup" aria-label="Artwork styles">
          {ai && <label className={`art-style${style === "" ? " picked" : ""}`}>
            <input type="radio" name="artwork-style" aria-label="Let AI choose" checked={style === ""} onChange={() => setStyle("")} disabled={busy} />
            <span className="art-style-auto"><Sparkles size={26} /></span><span>Let AI choose</span>
          </label>}
          {catalog.styles.map(item => <label key={item.id} className={`art-style${style === item.id ? " picked" : ""}`} title={item.detail}>
            <input type="radio" name="artwork-style" aria-label={item.name} checked={style === item.id} onChange={() => setStyle(item.id)} disabled={busy} />
            <img src={`/api/media/style-preview/${item.id}`} alt="" loading="lazy" /><span>{item.name}</span>
          </label>)}
        </div>
        <div className="artwork-settings">
          <label>Palette<select value={palette} onChange={event => setPalette(event.target.value)} disabled={busy}>
            <option value="">{ai ? "Let AI choose" : "Style default"}</option>
            {catalog.palettes.map(item => <option key={item.id} value={item.id}>{item.id.split("-").map(word => word[0].toUpperCase() + word.slice(1)).join(" ")}</option>)}
          </select></label>
          {!ai && swatches && <span className="artwork-swatches" aria-label="Selected palette">{swatches.map(color => <i key={color} style={{ background: color }} />)}</span>}
          <label className="artwork-text-toggle"><input type="checkbox" checked={includeText} onChange={event => setIncludeText(event.target.checked)} disabled={busy} />Include title and artist</label>
        </div>
        {ai && <label className="artwork-brief">Creative brief<textarea maxLength={600} rows={2} value={brief} onChange={event => setBrief(event.target.value)}
          placeholder="A white-label pressing with chrome rings and a cool blue tint…" disabled={busy} /></label>}
        <div className="artwork-submit">
          <button type="submit" className="primary" disabled={!track || busy || (ai ? !brief.trim() : !style)}>
            {ai ? <Sparkles size={15} /> : <ImagePlus size={15} />}{busy ? "Creating…" : cover?.url ? "Create another cover" : "Create cover"}
          </button>
          {message && <span className={failed ? "feedback error" : "feedback"} role="status">{message}</span>}
        </div>
      </> : <p className={catalogError ? "error" : "player-empty"} role="status">{catalogError || "Loading artwork styles…"}</p>}
    </form>
  </div>;
}
