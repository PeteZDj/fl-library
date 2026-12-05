import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Plus, Search, X } from "lucide-react";

const starters = ["Hip Hop", "House", "Afro House", "Techno", "Drum & Bass", "Ambient"];
const clean = value => value.trim().replace(/\s+/g, " ");
const key = value => value.toLocaleLowerCase();

export function tagSuggestions(notes, tracks) {
  const names = new Map();
  for (const tag of [
    ...Object.values(notes).flatMap(entry => entry.tags || []),
    ...Object.values(tracks).flatMap(entry => (entry.tags?.genre || "").split(/[,;\/]+/)),
    ...starters,
  ]) {
    const name = clean(tag);
    if (name && name.length <= 48 && !names.has(key(name))) names.set(key(name), name);
  }
  return [...names.values()];
}

export function AddTagButton({ name, onClick }) {
  return <button type="button" className="quick-tag-plus" title="Edit project tags" aria-label={`Edit tags for ${name}`}
    aria-haspopup="dialog" onClick={onClick}><Plus size={13} /></button>;
}

export function QuickTags({ picker, tags, suggestions, onSave, onClose }) {
  const anchor = picker.anchor;
  const [chosen, setChosen] = useState(tags);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [position, setPosition] = useState(null);
  const panel = useRef(null);
  const input = useRef(null);
  const term = clean(query);
  const lower = key(term);
  const candidates = new Map([...chosen, ...suggestions].map(tag => [key(tag), tag]));
  const available = [...candidates.values()].filter(tag => key(tag).includes(lower)).slice(0, 36);
  const isNew = Boolean(term) && !candidates.has(lower);

  useLayoutEffect(() => {
    function positionPanel() {
      const button = anchor.getBoundingClientRect();
      const { width, height } = panel.current.getBoundingClientRect();
      const below = button.bottom + 6;
      setPosition({
        left: Math.max(8, Math.min(button.left, window.innerWidth - width - 8)),
        top: Math.max(8, below + height <= window.innerHeight - 8 ? below : Math.min(button.top - height - 6, window.innerHeight - height - 8)),
      });
    }
    const observer = new ResizeObserver(positionPanel);
    observer.observe(panel.current);
    window.addEventListener("resize", positionPanel);
    positionPanel();
    input.current.focus();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", positionPanel);
      anchor.focus({ preventScroll: true });
    };
  }, [anchor]);

  function toggle(tag) {
    if (chosen.some(item => key(item) === key(tag))) {
      setChosen(chosen.filter(item => key(item) !== key(tag)));
    } else if (chosen.length < 30) {
      setChosen([...chosen, tag]);
    } else {
      setError("You can use up to 30 tags per project.");
      return;
    }
    setError("");
    setQuery("");
  }

  return createPortal(<div className="quick-tag-overlay" onPointerDown={event => {
    if (event.target === event.currentTarget && !busy) onClose();
  }} onKeyDown={event => {
    if (event.key === "Escape" && !busy) { event.stopPropagation(); onClose(); }
    if (event.key === "Tab") {
      const controls = [...panel.current.querySelectorAll("input, button:not(:disabled)")];
      const edge = event.shiftKey ? controls[0] : controls.at(-1);
      if (document.activeElement === edge) {
        event.preventDefault();
        (event.shiftKey ? controls.at(-1) : controls[0]).focus();
      }
    }
  }}>
    <section role="dialog" aria-modal="true" aria-label={`Tags for ${picker.name}`} ref={panel} className="panel quick-tags" style={position || { left: -1000 }}>
      <header><div><h2>Project tags</h2><small title={picker.name}>{picker.name}</small></div>
        <button type="button" className="icon-button" aria-label="Close tag picker" disabled={busy} onClick={onClose}><X size={16} /></button></header>
      <label className="quick-tag-search"><Search size={15} /><input ref={input} maxLength={48} value={query}
        placeholder="Find or create a tag" aria-label="Find or create a tag" onChange={event => setQuery(event.target.value)}
        onKeyDown={event => { if (event.key === "Enter" && term && !busy) { event.preventDefault(); toggle(candidates.get(lower) || term); } }} /></label>
      <div className="quick-tag-cloud" aria-label="Available tags">
        {available.map(tag => {
          const selected = chosen.some(item => key(item) === key(tag));
          return <button type="button" key={tag} aria-pressed={selected} disabled={busy} onClick={() => toggle(tag)}>
            {selected && <Check size={12} />}{tag}
          </button>;
        })}
        {isNew && <button type="button" disabled={busy} onClick={() => toggle(term)}><Plus size={13} />Add “{term}”</button>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <footer><small>{chosen.length} selected</small><button type="button" className="primary" disabled={busy} onClick={async () => {
        setBusy(true);
        try { await onSave(chosen); onClose(); }
        catch (err) { setError(err.message); setBusy(false); }
      }}>{busy ? "Saving…" : "Done"}</button></footer>
    </section>
  </div>, document.body);
}
