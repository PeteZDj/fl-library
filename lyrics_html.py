"""Keep the markup needed by the lyrics editor and reject active content."""

import base64
import binascii
from html import escape
from html.parser import HTMLParser
import re


MAX_DOCUMENT_BYTES = 8 * 1024 * 1024
ELEMENTS = set("b strong i em u s strike h1 h2 h3 h4 h5 h6 p div ul ol li blockquote br hr a img pre code span font".split())
VOID = {"br", "hr", "img"}
SKIP = {"script", "style", "iframe", "object", "template", "svg", "math"}
IMAGE = re.compile(r"data:image/(?:png|jpeg|gif|webp);base64,([A-Za-z0-9+/=]+)")
IMAGE_HEADERS = (b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff", b"GIF87a", b"GIF89a")
FOREGROUND = re.compile(r"#[0-9a-f]{3}(?:[0-9a-f]{3})?|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)", re.IGNORECASE)


def color_style(attributes):
    styles = dict(tuple(part.strip() for part in rule.split(":", 1))
                  for rule in (attributes.get("style") or "").split(";") if ":" in rule)
    color = styles.get("color") or attributes.get("color") or ""
    return f' style="color:{color}"' if FOREGROUND.fullmatch(color) else ""


class LyricsMarkup(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.open_tags = []
        self.skipped = []
        self.has_content = False

    def handle_starttag(self, tag, attrs):
        if tag in SKIP:
            self.skipped.append(tag)
        if self.skipped or tag not in ELEMENTS or len(self.open_tags) >= 60:
            return
        attributes = dict(attrs)
        if tag == "img":
            src = attributes.get("src") or ""
            match = IMAGE.fullmatch(src)
            if not match:
                return
            try:
                content = base64.b64decode(match[1], validate=True)
            except binascii.Error:
                return
            known_image = content.startswith(IMAGE_HEADERS) or (content.startswith(b"RIFF") and content[8:12] == b"WEBP")
            if len(content) > 2 * 1024 * 1024 or not known_image:
                return
            alt = escape((attributes.get("alt") or "Lyric image")[:160], quote=True)
            self.parts.append(f'<img src="{src}" alt="{alt}">')
            self.has_content = True
        elif tag == "a":
            href = (attributes.get("href") or "").strip()
            link = f' href="{escape(href, quote=True)}" rel="noreferrer"' if href.startswith(("https://", "http://", "mailto:")) else ""
            self.parts.append(f"<a{link}{color_style(attributes)}>")
        else:
            self.parts.append(f"<{self.output_tag(tag)}{color_style(attributes)}>")
        if tag not in VOID:
            self.open_tags.append(tag)

    def handle_endtag(self, tag):
        if self.skipped:
            if self.skipped[-1] == tag:
                self.skipped.pop()
            return
        if tag in self.open_tags:
            while (current := self.open_tags.pop()) != tag:
                self.parts.append(f"</{self.output_tag(current)}>")
            self.parts.append(f"</{self.output_tag(tag)}>")

    @staticmethod
    def output_tag(tag):
        return "h3" if tag in {"h4", "h5", "h6"} else tag

    def handle_data(self, data):
        if not self.skipped:
            self.has_content |= bool(data.strip())
            self.parts.append(escape(data, quote=False))


def clean_lyrics(markup):
    if not isinstance(markup, str) or len(markup.encode("utf-8")) > MAX_DOCUMENT_BYTES:
        raise ValueError("Keep each lyrics document under 8 MB.")
    parser = LyricsMarkup()
    parser.feed(markup)
    parser.close()
    return "".join(parser.parts + [f"</{parser.output_tag(tag)}>" for tag in reversed(parser.open_tags)]) if parser.has_content else ""
