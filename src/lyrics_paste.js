const sectionName = /^(?:(?:final|last|repeated)\s+)?(?:introduction|intro|verse|pre[ -]?chorus|chorus|hook|refrain|bridge|interlude|instrumental|breakdown|break|post[ -]?chorus|outro|coda)\b/i;
const bracketed = /^(?:\*\*|__)?\[([^\]\n]{1,100})\](?:\*\*|__)?(?:[ \t]+(.*))?$/;
const plainSection = /^(?:(?:final|last|repeated)\s+)?(?:introduction|intro|verse|pre[ -]?chorus|chorus|hook|refrain|bridge|interlude|instrumental|breakdown|break|post[ -]?chorus|outro|coda)\s*(?:\d+|x\d+)?\s*(?:[-–—:]\s*.+)?$/i;

const escaped = text => text.replace(/[&<>]/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character]);

function inline(text) {
  return escaped(text).replace(/(\*\*\*|___)(\S(?:.*?\S)?)\1|(\*\*|__)(\S(?:.*?\S)?)\3|(\*|_)([^\s*_](?:[^*_]*?[^\s*_])?)\5/g,
    (_, both, boldItalic, strong, bold, em, italic) => {
      if (both) return `<strong><em>${boldItalic}</em></strong>`;
      if (strong) return `<strong>${bold}</strong>`;
      return `<em>${italic}</em>`;
    });
}

function heading(line) {
  const markdown = line.match(/^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?$/);
  if (markdown) return { level: Math.min(3, markdown[1].length), title: markdown[2].replace(/^(\*\*|__)(.+)\1$/, "$2") };
  const bracket = line.match(bracketed);
  if (bracket && sectionName.test(bracket[1])) return { level: 2, title: bracket[1], words: bracket[2] };
  const unwrapped = line.replace(/^(\*\*|__)(.+)\1$/, "$2");
  if (plainSection.test(unwrapped)) return { level: 2, title: unwrapped };
  return null;
}

export function formatLyricPaste(plain) {
  const content = [];
  let stanza = [];
  let structured = false;
  function flush() {
    if (!stanza.length) return;
    content.push(`<p>${stanza.map(inline).join("<br>")}</p>`);
    stanza = [];
  }

  for (const line of plain.replace(/^\uFEFF/, "").split(/\r\n?|\n|\u2028/)) {
    const trimmed = line.trim();
    if (!trimmed) { flush(); continue; }
    const label = heading(trimmed);
    if (label) {
      flush();
      structured = true;
      content.push(`<h${label.level}>${inline(label.title.replace(/^\[([^\]]+)\]$/, "$1"))}</h${label.level}>`);
      if (label.words) stanza.push(label.words);
      continue;
    }
    stanza.push(line.trimEnd());
  }
  flush();
  return { html: content.join(""), structured };
}
