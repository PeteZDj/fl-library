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

export function looksLikeLyricsHtml(text) {
  return /<(?:!doctype\s+html|\/?(?:html|body|main|section|article|p|div|h[1-6]|br|strong|b|em|i|span|a|ul|ol|li|img|pre|blockquote)(?=[\s/>]))/i.test(text);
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

// Run after sanitizing: turn visually separate section markers in rich clipboard
// markup into headings while retaining the inline formatting on the lyric lines.
export function normalizeLyricMarkup(html) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const root = template.content;
  if (!root.children.length) {
    const text = root.textContent;
    return text.trim() ? formatLyricPaste(text).html : html;
  }
  const blocks = "p,div,h1,h2,h3,ul,ol,blockquote,pre,hr";

  function promote(nodes, container, before = null) {
    const lines = [document.createDocumentFragment()];
    function append(node, wrappers) {
      if (node.nodeName === "BR") {
        lines.push(document.createDocumentFragment());
      } else if (node.nodeType === Node.TEXT_NODE) {
        const parts = node.data.split(/\r\n?|\n/);
        parts.forEach((part, index) => {
          if (index) lines.push(document.createDocumentFragment());
          if (part) appendLeaf(document.createTextNode(part), wrappers);
        });
      } else if (node.nodeName === "IMG") {
        appendLeaf(node.cloneNode(false), wrappers);
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        [...node.childNodes].forEach(child => append(child, [...wrappers, node]));
      }
    }
    function appendLeaf(node, wrappers) {
      for (const original of [...wrappers].reverse()) {
        const wrapper = original.cloneNode(false);
        wrapper.append(node);
        node = wrapper;
      }
      lines.at(-1).append(node);
    }
    nodes.forEach(node => append(node, []));
    const labels = lines.map(line => heading(line.textContent.trim()));
    if (!labels.some(Boolean)) return false;
    let stanza;
    lines.forEach((line, index) => {
      const label = labels[index];
      if (label) {
        stanza = null;
        const title = document.createElement(`h${label.level}`);
        title.textContent = label.title.replace(/^\[([^\]]+)\]$/, "$1");
        container.insertBefore(title, before);
        if (!label.words) return;
        line.replaceChildren(document.createTextNode(label.words));
      }
      if (!line.textContent.trim() && !line.querySelector("img")) { stanza = null; return; }
      if (!stanza) {
        stanza = document.createElement("p");
        container.insertBefore(stanza, before);
      } else {
        stanza.append(document.createElement("br"));
      }
      stanza.append(line);
    });
    return true;
  }

  for (const block of [...root.querySelectorAll("p,div")]) {
    if (block.querySelector(blocks)) continue;
    if (promote([...block.childNodes], block.parentNode, block)) block.remove();
  }
  let inlineRun = [];
  function flush() {
    if (inlineRun.length && promote(inlineRun, root, inlineRun[0])) inlineRun.forEach(node => node.remove());
    inlineRun = [];
  }
  for (const node of [...root.childNodes]) {
    if (node.matches?.(blocks)) flush();
    else inlineRun.push(node);
  }
  flush();
  for (const node of root.querySelectorAll("h1,h2,h3")) {
    const label = heading(node.textContent.trim());
    if (label && !label.words && /^(?:\*\*|__|\[)/.test(node.textContent.trim())) node.textContent = label.title;
  }
  return template.innerHTML;
}
