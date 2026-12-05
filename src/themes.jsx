import React, { useState } from "react";

export const themes = [
  { id: "white", name: "Studio White", detail: "Bright white panels and a graphite accent.", swatches: ["#ffffff", "#edf0f3", "#253344"] },
  { id: "light", name: "Original Light", detail: "Lavender accents on a light workspace.", swatches: ["#f7f7fb", "#eeeafc", "#5045a6"] },
  { id: "paper", name: "Warm Paper", detail: "Warm ivory with terracotta controls.", swatches: ["#f7f2e9", "#e9ded0", "#8a4433"] },
  { id: "dark", name: "Original Dark", detail: "Charcoal panels and amber controls.", swatches: ["#11131b", "#242836", "#f2b96a"] },
  { id: "midnight", name: "Midnight Blue", detail: "Deep blue with cool mint accents.", swatches: ["#0e1722", "#233345", "#8fdbcb"] },
];

export function ThemePicker({ theme, onApply }) {
  const [choice, setChoice] = useState(theme);
  return <div className="theme-picker">
    <div className="theme-options" role="radiogroup" aria-label="Library themes">
      {themes.map(item => <label className={choice === item.id ? "chosen" : ""} key={item.id}>
        <input type="radio" name="library-theme" aria-label={item.name} value={item.id} checked={choice === item.id} onChange={() => setChoice(item.id)} />
        <span className="theme-swatch" style={{ "--swatch-base": item.swatches[0], "--swatch-panel": item.swatches[1], "--swatch-accent": item.swatches[2] }} aria-hidden="true">
          <i /><i /><i />
        </span>
        <span><strong>{item.name}</strong><small>{item.detail}</small></span>
      </label>)}
    </div>
    <button className="primary" onClick={() => onApply(choice)} disabled={choice === theme}>Apply theme</button>
  </div>;
}
