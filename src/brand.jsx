import React, { useState } from "react";

export const iconIdeas = [
  { id: "bold-fl", name: "Bold FL", detail: "A simple, heavy FL lettermark.", bg: "#252a34", fg: "#ffffff", accent: "#ffffff" },
  { id: "stack", name: "Pulse Stack", detail: "Layered record sleeves with a studio pulse.", bg: "#493b86", fg: "#e5dcff", accent: "#a391f2" },
  { id: "tape", name: "Tape Grid", detail: "A cassette distilled into a crisp sequencer grid.", bg: "#213c3c", fg: "#c3f2db", accent: "#65cab4" },
  { id: "day", name: "Day Dial", detail: "A record and a calendar marker in one shape.", bg: "#582747", fg: "#ffe4ec", accent: "#f6a778" },
  { id: "loop", name: "Loop Cabinet", detail: "A file tab wrapped around a continuous loop.", bg: "#253a5a", fg: "#e0f1ff", accent: "#85c8f7" },
  { id: "flag", name: "Signal Flag", detail: "An abstract F that reads like a play button.", bg: "#36292d", fg: "#ffe5c4", accent: "#ffa075" },
];

const original = { id: "original", bg: "#5045a6", fg: "#fff", accent: "#dad2ff" };

const drawings = {
  original: <path d="M9 24v-5m5 9V15m5 18V10m5 19V14m5 12v-9m5 7v-5" />,
  "bold-fl": <path d="M7.5 12h13v4.1h-8.4v3.7h7.2v4.1h-7.2V31H7.5zm15.3 0h4.7v14.8H36V31H22.8z" fill="currentColor" stroke="none" />,
  stack: <><path d="M9 28l12 7 13-7M9 34l12 7 13-7" stroke="var(--logo-accent)" /><path d="M7 18l14-8 15 8-15 9z" /><path d="M13 18h5l2-3 3 6 2-3h5" strokeWidth="1.6" /></>,
  tape: <><rect x="7" y="12" width="29" height="22" rx="5" /><path d="M13 34l4-6h9l4 6" stroke="var(--logo-accent)" /><circle cx="15.5" cy="20.5" r="2.8" /><circle cx="27.5" cy="20.5" r="2.8" /><path d="M20 20.5h3M13 9v3m17-3v3" stroke="var(--logo-accent)" /></>,
  day: <><path d="M33 20a12 12 0 1 1-9-9" /><path d="M29 21a7 7 0 1 1-7-5" stroke="var(--logo-accent)" /><circle cx="21" cy="23" r="1.6" fill="currentColor" stroke="none" /><path d="M30 8v11m-5-5.5h10" stroke="var(--logo-accent)" /></>,
  loop: <><path d="M7 14a3 3 0 0 1 3-3h7l3 4h13a3 3 0 0 1 3 3v13a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3z" /><path d="M13 25c0-5 6-5 9 0s9 5 9 0-6-5-9 0-9 5-9 0" stroke="var(--logo-accent)" /></>,
  flag: <><path d="M11 9h22l-7 8H18v5h11l-6 7h-5v7l-7-4z" fill="currentColor" stroke="none" /><path d="M27 22l10 5-10 6z" fill="var(--logo-accent)" stroke="none" /></>,
};

export function BrandName() {
  return <span className="brand-name"><b>FL</b> Library</span>;
}

export function BrandIcon({ icon, id }) {
  const style = iconIdeas.find(idea => idea.id === icon) || original;
  return <svg id={id} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 43 43" aria-hidden="true"
    style={{ "--logo-accent": style.accent, color: style.fg }}>
    <rect width="43" height="43" rx="11" fill={style.bg} />
    <g fill="none" stroke={style.fg} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">{drawings[style.id]}</g>
  </svg>;
}

export function IconPicker({ icon, onApply }) {
  const [choice, setChoice] = useState(icon);
  return <div className="icon-picker">
    <div className="icon-wordmark"><BrandIcon icon={choice} /><BrandName /></div>
    <div className="icon-options" role="radiogroup" aria-label="FL Library icon concepts">
      {iconIdeas.map(idea => <label key={idea.id} className={choice === idea.id ? "chosen" : ""}>
        <input type="radio" name="brand-icon" value={idea.id} aria-label={idea.name} checked={choice === idea.id} onChange={() => setChoice(idea.id)} />
        <BrandIcon icon={idea.id} /><span><strong>{idea.name}</strong><small>{idea.detail}</small></span>
      </label>)}
    </div>
    <div className="icon-modal-actions">
      <button className="secondary" onClick={() => onApply("original")}>Use original waveform</button>
      <button className="primary" disabled={choice === icon} onClick={() => onApply(choice)}>Apply icon</button>
    </div>
  </div>;
}
