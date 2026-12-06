import React, { useEffect, useRef, useState } from "react";
import { Bold, Code2, Heading2, ImagePlus, Italic, Link2, List, ListOrdered, Maximize2, Palette, Quote, Underline } from "lucide-react";
import { getJSON } from "./api.js";
import { AnalyzeButton, TonalTags } from "./music_ui.jsx";
import { formatLyricPaste, looksLikeLyricsHtml, normalizeLyricMarkup } from "./lyrics_paste.js";

const formats = [
  ["Bold", Bold, "bold"], ["Italic", Italic, "italic"], ["Underline", Underline, "underline"],
  ["Heading", Heading2, "formatBlock", "h2"], ["Bullet list", List, "insertUnorderedList"],
  ["Numbered list", ListOrdered, "insertOrderedList"], ["Quote", Quote, "formatBlock", "blockquote"],
];
const imageType = /^image\/(?:png|jpeg|gif|webp)$/;
const sections = ["Title", "Verse", "Pre-Chorus", "Chorus", "Bridge", "Outro"];
const textColors = [
  ["Slate", "#475569"], ["Blue", "#2757b8"], ["Purple", "#7c3aaa"],
  ["Rose", "#a62957"], ["Teal", "#11746d"], ["Amber", "#a24b16"],
];

function referenceUrls(text) {
  const urls = new Set();
  for (const match of text.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    let value = match[0].replace(/[.,;!?\]}]+$/, "");
    while (value.endsWith(")") && value.split(")").length > value.split("(").length) value = value.slice(0, -1);
    try { urls.add(new URL(value).href); } catch { /* Incomplete URLs stay in the note. */ }
  }
  return [...urls];
}

export function LyricsEditor({ id, title, drafts, track, info, onAnalyze, onExpand, onDone, onSaved }) {
  const editor = useRef(null);
  const upload = useRef(null);
  const selection = useRef(null);
  const pasteHistory = useRef(null);
  const draftMetadata = useRef({ author: "", references: "" });
  const [sourceMode, setSourceMode] = useState(false);
  const [source, setSource] = useState("");
  const [author, setAuthor] = useState("");
  const [references, setReferences] = useState("");
  const [colorMenu, setColorMenu] = useState(false);
  const [color, setColor] = useState("#2757b8");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const path = `/api/lyrics/${id}`;
  const links = referenceUrls(references);

  useEffect(() => {
    let active = true;
    function restoreMetadata(document) {
      const author = document.author || "";
      const references = document.references || "";
      draftMetadata.current = { author, references };
      setAuthor(author);
      setReferences(references);
    }
    const draft = drafts.current.get(id);
    if (draft) {
      restoreMetadata(draft);
      if (draft.source) { setSource(draft.html); setSourceMode(true); }
      else editor.current.innerHTML = draft.html;
      setDirty(true);
      setLoading(false);
    } else {
      getJSON(path).then(result => {
        if (active) {
          const fixed = normalizeLyricMarkup(result.html);
          restoreMetadata(result);
          editor.current.innerHTML = fixed;
          if (fixed !== result.html) change(fixed);
        }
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

  function change(html, raw = false, metadata = {}) {
    draftMetadata.current = { ...draftMetadata.current, ...metadata };
    drafts.current.set(id, { html, source: raw, ...draftMetadata.current });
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

  function insertMarkup(html) {
    if (!html) return;
    if (!/<h[1-3]\b/i.test(html)) { command("insertHTML", html); return; }
    const target = editor.current;
    if (!target) return;
    target.focus();
    const activeRange = selection.current;
    const prefix = document.createRange();
    const suffix = document.createRange();
    prefix.selectNodeContents(target);
    suffix.selectNodeContents(target);
    if (activeRange && target.contains(activeRange.commonAncestorContainer)) {
      prefix.setEnd(activeRange.startContainer, activeRange.startOffset);
      suffix.setStart(activeRange.endContainer, activeRange.endOffset);
    } else {
      suffix.collapse(false);
    }
    const before = target.innerHTML;
    const leading = prefix.cloneContents();
    const trailing = suffix.cloneContents();
    const block = document.createElement("template");
    block.innerHTML = html;
    const last = block.content.lastChild;
    const meaningful = fragment => fragment.textContent.trim() || fragment.querySelector("img,hr");
    target.replaceChildren(
      ...(meaningful(leading) ? [leading] : []),
      block.content,
      ...(meaningful(trailing) ? [trailing] : [])
    );
    const cursor = window.getSelection();
    const end = document.createRange();
    end.setStartAfter(last);
    end.collapse(true);
    cursor.removeAllRanges();
    cursor.addRange(end);
    remember();
    const after = target.innerHTML;
    pasteHistory.current = { before, after };
    change(after);
  }

  function replayPaste(event) {
    const history = pasteHistory.current;
    if (!history || !(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    const undo = key === "z" && !event.shiftKey;
    const redo = key === "y" || key === "z" && event.shiftKey;
    const current = editor.current.innerHTML;
    if (!(undo && current === history.after || redo && current === history.before)) return;
    event.preventDefault();
    const html = undo ? history.before : history.after;
    editor.current.innerHTML = html;
    selection.current = null;
    change(html);
  }

  function submit(html, preview) {
    return getJSON(path, { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(preview ? { html, preview } : { html, author, references }) });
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
      const html = await parseInput(source);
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

  async function parseInput(input, rich = "") {
    if (looksLikeLyricsHtml(input)) return normalizeLyricMarkup((await submit(input, true)).html);
    const plain = formatLyricPaste(input);
    if (!rich) return plain.html;
    const html = normalizeLyricMarkup((await submit(rich, true)).html);
    return plain.structured && !/<h[1-3]\b/i.test(html) ? plain.html : html || plain.html;
  }

  function paste(event, asSource = false) {
    event.preventDefault();
    const image = [...event.clipboardData.files].find(file => imageType.test(file.type));
    if (image && !asSource) { remember(); addImage(image); return; }
    const html = event.clipboardData.getData("text/html");
    const plain = event.clipboardData.getData("text/plain");
    if (asSource) {
      const field = event.currentTarget;
      const start = field.selectionStart;
      const end = field.selectionEnd;
      run(async () => {
        const parsed = await parseInput(plain, html);
        if (!editor.current || !parsed) return;
        const next = source.slice(0, start) + parsed + source.slice(end);
        setSource(next);
        change(next, true);
        requestAnimationFrame(() => field.setSelectionRange(start + parsed.length, start + parsed.length));
      });
      return;
    }
    remember();
    if (html || looksLikeLyricsHtml(plain)) run(async () => insertMarkup(await parseInput(plain, html)));
    else insertMarkup(formatLyricPaste(plain).html);
  }

  function applyColor(value) {
    setColor(value);
    setColorMenu(false);
    document.execCommand("styleWithCSS", false, true);
    try { command("foreColor", value); }
    finally { document.execCommand("styleWithCSS", false, false); }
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
      const result = await submit(sourceMode ? await parseInput(original) : original, false);
      const pending = drafts.current.get(id);
      if (!editor.current || pending?.html !== original || pending.author !== author || pending.references !== references) return;
      editor.current.innerHTML = result.html;
      selection.current = null;
      setAuthor(result.author);
      setReferences(result.references);
      draftMetadata.current = { author: result.author, references: result.references };
      if (sourceMode) setSource(result.html);
      drafts.current.delete(id);
      setDirty(false);
      setMessage("Lyrics saved");
      onSaved?.(id, Boolean(result.html));
      if (close) onDone();
    });
  }

  function importEmbedded() {
    run(async () => {
      const { text } = await getJSON(`/api/embedded-lyrics/${track.id}`);
      if (!text) throw new Error("No embedded lyrics were found in this MP3.");
      const html = formatLyricPaste(text).html;
      if (sourceMode) {
        const next = source + html;
        setSource(next);
        change(next, true);
      } else {
        insertMarkup(html);
      }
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
          change(sourceMode ? source : editor.current.innerHTML, sourceMode, { author: event.target.value });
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
      {!sourceMode && <div className="lyrics-colors" onKeyDown={event => {
        if (event.key === "Escape" && colorMenu) { event.stopPropagation(); setColorMenu(false); }
      }}>
        <button type="button" className="icon-button lyrics-color-toggle" aria-expanded={colorMenu} aria-label="Text color" title="Text color"
          disabled={loading || busy} onMouseDown={event => event.preventDefault()} onClick={() => { remember(); setColorMenu(open => !open); }}>
          <Palette size={16} /><span aria-hidden="true" style={{ backgroundColor: color }} />
        </button>
        {colorMenu && <div className="panel lyrics-color-menu" role="group" aria-label="Lyrics text colors">
          <div className="lyrics-swatches">{textColors.map(([name, value]) => <button type="button" key={value}
            aria-label={name} aria-pressed={color.toLowerCase() === value} title={name} style={{ backgroundColor: value }}
            onMouseDown={event => event.preventDefault()} onClick={() => applyColor(value)} />)}</div>
          <div className="lyrics-custom-color"><label>Custom <input type="color" aria-label="Custom lyrics text color" value={color}
            onChange={event => setColor(event.target.value)} /></label>
            <button type="button" className="secondary" onClick={() => applyColor(color)}>Apply</button></div>
        </div>}
      </div>}
      {info?.hasLyrics && <button type="button" className="secondary" disabled={loading || busy} onMouseDown={event => event.preventDefault()}
        onClick={importEmbedded}>Insert MP3 lyrics</button>}
      <button type="button" className="secondary lyrics-mode" aria-pressed={sourceMode} disabled={loading || busy}
        onClick={switchMode}><Code2 size={15} />{sourceMode ? "Rich text" : "HTML"}</button>
      <input ref={upload} type="file" hidden accept="image/png,image/jpeg,image/gif,image/webp" onChange={event => {
        addImage(event.target.files[0]);
        event.target.value = "";
      }} />
    </div>
    <div className="lyrics-body">
      <div className="lyrics-writing">
        <div ref={editor} className="lyrics-content" role="textbox" aria-label="Song lyrics" aria-multiline="true"
          contentEditable={!loading} hidden={sourceMode} spellCheck suppressContentEditableWarning
          data-placeholder={loading ? "Loading lyrics…" : "Write or paste your lyrics…"}
          onInput={event => { remember(); change(event.currentTarget.innerHTML); }} onPointerDown={() => setColorMenu(false)}
          onKeyDown={replayPaste} onKeyUp={remember} onMouseUp={remember} onPaste={paste} onDrop={event => {
            event.preventDefault(); remember(); addImage(event.dataTransfer.files[0]);
          }} />
        {sourceMode && <textarea aria-label="Lyrics HTML" className="lyrics-content lyrics-source" value={source} readOnly={busy}
          onPaste={event => paste(event, true)} onChange={event => {
          setSource(event.target.value); change(event.target.value, true);
        }} />}
      </div>
      <aside className="lyrics-references" aria-label="Lyrics references">
        <h3><label htmlFor={`lyric-references-${id}`}>References</label></h3>
        <textarea id={`lyric-references-${id}`} aria-label="Notes and references" maxLength={12000} disabled={loading}
          value={references} placeholder="Paste notes, links, or ideas for this song…" onChange={event => {
            setReferences(event.target.value);
            change(sourceMode ? source : editor.current.innerHTML, sourceMode, { references: event.target.value });
          }} />
        {links.length > 0 && <ul aria-label="Reference links">{links.map(url => <li key={url}>
          <a href={url} target="_blank" rel="noreferrer"><Link2 size={14} /><span>{url}</span></a>
        </li>)}</ul>}
      </aside>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    <footer><p role="status">{message || (dirty ? "Unsaved changes" : "")}</p>
      <div><button className={onDone ? "secondary" : "primary"} type="button" disabled={loading || busy || !dirty}
        onClick={() => saveLyrics()}>Save lyrics</button>
        {onDone && <button className="primary" type="button" disabled={loading || busy} onClick={() => saveLyrics(true)}>Done</button>}
      </div>
    </footer>
  </section>;
}
