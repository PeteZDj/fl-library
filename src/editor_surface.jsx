import React, { useId, useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";

// Keep the same form and its draft mounted while moving into the top layer.
export function EditorSurface({ title, expanded, onClose, toolbar, children }) {
  const dialog = useRef(null);
  const label = useId();

  useLayoutEffect(() => {
    const panel = dialog.current;
    if (panel.open) panel.close();
    if (expanded) panel.showModal();
    else panel.setAttribute("open", "");
  }, [expanded]);

  return <dialog ref={dialog} role={expanded ? "dialog" : "presentation"} aria-labelledby={expanded ? label : undefined}
    className={expanded ? "modal editor-surface editor-surface-expanded" : "editor-surface editor-surface-inline"}
    onCancel={event => { if (expanded) { event.preventDefault(); onClose(); } }}>
    {expanded && <header className="modal-head">
      <h2 id={label}>{title}</h2>
      <div className="editor-surface-actions">{toolbar}
        <button type="button" className="icon-button" aria-label="Close expanded editor" title="Close expanded editor" onClick={onClose}><X size={20} /></button>
      </div>
    </header>}
    <div className="editor-surface-body">{children}</div>
  </dialog>;
}
