export const shortcutGroups = [
  { title: "Library", items: [["↑ / ↓", "Focus the previous or next save"], ["Enter", "Play the focused save"], ["/", "Focus project search"], ["?", "Show keyboard shortcuts"]] },
  { title: "Playback", items: [["K or Space", "Play or pause"], ["J / L", "Seek back or ahead 5 seconds"], ["[ / ]", "Previous or next track"], ["M", "Mute or unmute"]] },
];

export function ignoreShortcut(event) {
  return event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.target?.isContentEditable
    || Boolean(event.target?.closest?.("input, textarea, select, [role='textbox']") || document.querySelector("dialog[open]:not(.editor-surface-inline)"));
}

export function projectKey(event, project, audition) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key === "Enter") {
    event.preventDefault();
    if (!event.repeat) audition(project);
    return;
  }
  const arrows = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 };
  if (!arrows[event.key]) return;
  const list = event.currentTarget.closest(".table-wrap, .creative-list");
  if (!list) return;
  const entries = Array.from(list.querySelectorAll(".library-entry"));
  const next = entries[entries.indexOf(event.currentTarget) + arrows[event.key]];
  if (next) { event.preventDefault(); next.focus(); }
}
