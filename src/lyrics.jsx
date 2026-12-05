import React, { useEffect, useRef, useState } from "react";
import { Bold, Code2, Heading2, ImagePlus, Italic, List, ListOrdered, Maximize2, Quote, Underline } from "lucide-react";
import { getJSON } from "./api.js";
import { AnalyzeButton, TonalTags } from "./music_ui.jsx";

const formats = [
  ["Bold", Bold, "bold"], ["Italic", Italic, "italic"], ["Underline", Underline, "underline"],
  ["Heading", Heading2, "formatBlock", "h2"], ["Bullet list", List, "insertUnorderedList"],
  ["Numbered list", ListOrdered, "insertOrderedList"], ["Quote", Quote, "formatBlock", "blockquote"],
];
const imageType = /^image\/(?:png|jpeg|gif|webp)$/;
const sections = ["Title", "Verse", "Pre-Chorus", "Chorus", "Bridge", "Outro"];

export function LyricsEditor({ id, title, drafts, track, info, onAnalyze, onExpand, onDone }) {
  const editor = useRef(null);
  const upload = useRef(null);
  const selection = useRef(null);
  const [sourceMode, setSourceMode] = useState(false);
  const [source, setSource] = useState("");
  const [author, setAuthor] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const path = `/api/lyrics/${id}`;

  useEffect(() => {
    let active = true;
    const draft = drafts.current.get(id);
    if (draft) {
      setAuthor(draft.author || "");
      if (draft.source) { setSource(draft.html); setSourceMode(true); }
      else editor.current.innerHTML = draft.html;
      setDirty(true);
      setLoading(false);
    } else {
      getJSON(path).then(result => {
        if (active) { editor.current.innerHTML = result.html; setAuthor(result.author); }
      })
        .catch(err => { if (active) setError(err.message); })
        .finally(() => { if (active) setLoading(false); });
    }
    return () => { active = false; };
  }, [drafts, id, path]);

  function remember() {
    const range = window.getSelection();
    if (range.rangeCount && editor.current.contains(range.anchorNode)) selection.current = range.getRangeAt(0).cloneRange();
  }

  function change(html, raw = false, authorValue = author) {
    drafts.current.set(id, { html, source: raw, author: authorValue });
    setDirty(true);
    setMessage("");
  }

  function command(name, value) {
    if (!editor.current) return;
    editor.current.focus();
    if (selection.current && editor.current.contains(selection.current.commonAncestorContainer)) {
      const range = window.getSelection();
      range.removeAllRanges();
      range.addRange(selection.current);
    }
    document.execCommand(name, false, value);
    remember();
    change(editor.current.innerHTML);
  }

  function submit(html, preview) {
    return getJSON(path, { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(preview ? { html, preview } : { html, author }) });
  }

  async function run(task) {
    setBusy(true);
    setError("");
    try { await task(); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  function switchMode() {
    if (!sourceMode) {
      setSource(editor.current.innerHTML);
      setSourceMode(true);
      return;
    }
    run(async () => {
      const { html } = await submit(source, true);
      editor.current.innerHTML = html;
      selection.current = null;
      setSourceMode(false);
      if (dirty) change(html);
    });
  }

  function addImage(file) {
    if (!file) return;
    run(async () => {
      if (!imageType.test(file.type) || file.size > 2 * 1024 * 1024) throw new Error("Choose a PNG, JPEG, GIF, or WebP under 2 MB.");
      const url = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("The image could not be read."));
        reader.readAsDataURL(file);
      });
      const image = document.createElement("img");
      image.src = url;
      image.alt = file.name;
      command("insertHTML", image.outerHTML);
    });
  }

  function paste(event) {
    event.preventDefault();
    remember();
    const image = [...event.clipboardData.files].find(file => imageType.test(file.type));
    if (image) { addImage(image); return; }
    const html = event.clipboardData.getData("text/html");
    const plain = event.clipboardData.getData("text/plain");
    if (html) run(async () => command("insertHTML", (await submit(html, true)).html));
    else command("insertText", plain);
  }

  function insertSection(section) {
    const heading = document.createElement(section === "Title" ? "h1" : "h2");
    heading.textContent = section === "Title" ? title : section;
    command("insertHTML", `${heading.outerHTML}<p><br></p>`);
  }

  function saveLyrics(close = false) {
    if (!dirty) { if (close) onDone(); return; }
    run(async () => {
      const original = sourceMode ? source : editor.current.innerHTML;
      const result = await submit(original, false);
      const pending = drafts.current.get(id);
      if (!editor.current || pending?.html !== original || pending.author !== author) return;
      editor.current.innerHTML = result.html;
      selection.current = null;
      setAuthor(result.author);
      if (sourceMode) setSource(result.html);
      drafts.current.delete(id);
      setDirty(false);
      setMessage("Lyrics saved");
      if (close) onDone();
    });
  }

  return <section className="lyrics-panel" aria-label="Lyrics editor">
    <header className="lyrics-heading">
      <div><h2>{onDone ? title : "Lyrics"}</h2>{!onDone && <p title={title}>{title}</p>}</div>
      {onExpand && <button type="button" className="icon-button" aria-label="Open full-screen lyrics" title="Full screen"
        disabled={busy} onClick={onExpand}><Maximize2 size={17} /></button>}
    </header>
    <div className="lyrics-metadata">
      <label>Author<input aria-label="Lyrics author" maxLength={160} value={author} disabled={loading}
        placeholder={info?.tags?.composer || info?.tags?.artist || "Add author"} onChange={event => {
          setAuthor(event.target.value);
          change(sourceMode ? source : editor.current.innerHTML, sourceMode, event.target.value);
        }} /></label>
      <div className="lyrics-tonal">
        <span className="save-tags"><TonalTags info={info} />
          {!info?.tags?.bpm && !info?.analysis?.bpm && <span className="tag neutral">BPM —</span>}
          {!info?.tonal?.key && !info?.analysis?.key && <span className="tag neutral">Key —</span>}
        </span>
        {track && (!info?.tags?.bpm && !info?.analysis?.bpm || !info?.tonal?.key && !info?.analysis?.key) &&
          <AnalyzeButton track={track} request={getJSON} onResult={onAnalyze} />}
      </div>
    </div>
    {!sourceMode && <div className="lyrics-sections" role="group" aria-label="Insert song section">
      {sections.map(section => <button type="button" key={section} className="secondary" disabled={loading || busy}
        title={`Insert ${section.toLowerCase()}`} onMouseDown={event => event.preventDefault()} onClick={() => insertSection(section)}>{section}</button>)}
    </div>}
    <div role="toolbar" aria-label="Lyrics formatting" className="lyrics-toolbar">
      {!sourceMode && formats.map(([label, Icon, action, argument]) => <button key={label} type="button"
        className="icon-button" aria-label={label} title={label} disabled={loading || busy}
        onMouseDown={event => event.preventDefault()} onClick={() => command(action, argument)}><Icon size={16} /></button>)}
      {!sourceMode && <button type="button" className="icon-button" aria-label="Add lyrics image" title="Add image" disabled={loading || busy}
        onMouseDown={event => event.preventDefault()} onClick={() => { remember(); upload.current.click(); }}><ImagePlus size={16} /></button>}
      <button type="button" className="secondary lyrics-mode" aria-pressed={sourceMode} disabled={loading || busy}
        onClick={switchMode}><Code2 size={15} />{sourceMode ? "Rich text" : "HTML"}</button>
      <input ref={upload} type="file" hidden accept="image/png,image/jpeg,image/gif,image/webp" onChange={event => {
        addImage(event.target.files[0]);
        event.target.value = "";
      }} />
    </div>
    <div ref={editor} className="lyrics-content" role="textbox" aria-label="Song lyrics" aria-multiline="true"
      contentEditable={!loading} hidden={sourceMode} spellCheck suppressContentEditableWarning
      data-placeholder={loading ? "Loading lyrics…" : "Write or paste your lyrics…"}
      onInput={event => { remember(); change(event.currentTarget.innerHTML); }}
      onKeyUp={remember} onMouseUp={remember} onPaste={paste} onDrop={event => {
        event.preventDefault(); remember(); addImage(event.dataTransfer.files[0]);
      }} />
    {sourceMode && <textarea aria-label="Lyrics HTML" className="lyrics-content lyrics-source" value={source} onChange={event => {
      setSource(event.target.value); change(event.target.value, true);
    }} />}
    {error && <p className="error" role="alert">{error}</p>}
    <footer><p role="status">{message || (dirty ? "Unsaved changes" : "")}</p>
      <div><button className={onDone ? "secondary" : "primary"} type="button" disabled={loading || busy || !dirty}
        onClick={() => saveLyrics()}>Save lyrics</button>
        {onDone && <button className="primary" type="button" disabled={loading || busy} onClick={() => saveLyrics(true)}>Done</button>}
      </div>
    </footer>
  </section>;
}
