"""Read FL Studio save metadata from its event stream."""

import re
import struct

VERSION = re.compile(rb"\d+\.\d+(?:\.\d+){0,2}")


LAYOUTS = (88, 80, 60, 32, 28)


def event_stream(data):
    pos = 22
    extended = False
    while pos < len(data):
        tag = data[pos]
        pos += 1
        group = tag >> 6
        if tag == 172 and extended:
            if pos + 4 > len(data):
                raise ValueError("Truncated extended event ID")
            tag = struct.unpack_from("<I", data, pos)[0]
            pos += 4
            group = tag >> 30
        if group < 3:
            size = 1 << group
        else:
            size = 0
            for shift in range(0, 35, 7):
                if pos >= len(data):
                    raise ValueError("Truncated event length")
                byte = data[pos]
                pos += 1
                size |= (byte & 127) << shift
                if byte < 128:
                    break
            else:
                raise ValueError("Unsupported event length")
        end = pos + size
        if end > len(data):
            raise ValueError("Truncated project event")
        if tag == 199:
            version = bytes(data[pos:end]).rstrip(b"\0")
            if VERSION.fullmatch(version):
                extended = tuple(map(int, version.split(b"."))) >= (25, 2, 3)
        yield tag, data[pos:end]
        pos = end


def count_clips(payload, flags, version):
    if not payload:
        return 0
    if version and version < (8, 1):
        width = 20 if version < (3, 6, 6) else 28
        if len(payload) % width == 0 and all(
            20480 in struct.unpack_from("<HH", payload, offset + 4)
            for offset in range(0, len(payload), width)
        ):
            return len(payload) // width
    preferred = 88 if flags & 8 else 80 if flags & 2 else None
    if preferred is None and version and version >= (21, 0) and flags is not None:
        preferred = 60
    valid = [width for width in LAYOUTS if len(payload) % width == 0 and all(
        struct.unpack_from("<HH", payload, offset + 4)[0] == 20480
        and struct.unpack_from("<H", payload, offset + 12)[0] < 2000
        for offset in range(0, len(payload), width)
    )]
    if preferred in valid:
        return len(payload) // preferred
    if len(valid) == 1:
        return len(payload) // valid[0]
    return None


def project_metadata(data):
    version = title = issue = ""
    status, clips, saved_clips, notes = "Unknown", None, None, None
    if not data:
        return "", "", "Unknown", None, None, None, "Empty file"
    if data[:8] != b"FLhd\x06\x00\x00\x00" or data[14:18] != b"FLdt" or len(data) < 22:
        return "", "", "Unknown", None, None, None, "FLP header not recognized"
    expected = 22 + struct.unpack_from("<I", data, 18)[0]
    if expected != len(data):
        issue = "FLP data length differs from file size"
    arrangements = {}
    current = active = None
    flags = 0
    version_parts = ()
    has_notes = False
    legacy_blocks = 0
    try:
        for tag, payload in event_stream(memoryview(data[:expected])):
            if tag == 199 and not version:
                version_text = bytes(payload).rstrip(b"\0")
                if not VERSION.fullmatch(version_text):
                    raise ValueError("FL Studio version event not recognized")
                version = version_text.decode("ascii")
                version_parts = tuple(map(int, version.split(".")))
            elif tag == 194 and not title:
                encoding = "utf-16le" if version_parts >= (11, 5) else "cp1252"
                title = bytes(payload).decode(encoding, "replace").strip("\0 \t\r\n")
            elif tag == 169:
                flags = int.from_bytes(payload, "little")
            elif tag == 99:
                current = int.from_bytes(payload, "little")
                arrangements.setdefault(current, [])
            elif tag == 100:
                active = int.from_bytes(payload, "little")
            elif tag == 129 and version_parts and version_parts < (12, 0):
                legacy_blocks += 1
            elif tag == 233:
                arrangements.setdefault(current, []).append(count_clips(payload, flags, version_parts))
            elif tag == 224 and payload:
                has_notes = True
        if not issue and version:
            notes = "Yes" if has_notes else "No"
            if any(None in values for values in arrangements.values()):
                status = "Playlist data present"
                issue = "Playlist record size not recognized"
            else:
                counts = {key: sum(values) for key, values in arrangements.items()}
                clips = sum(counts.values())
                if not clips and legacy_blocks:
                    status = "Legacy Playlist blocks"
                    issue = f"{legacy_blocks:,} legacy pattern placements"
                elif not clips:
                    status, saved_clips = "No Playlist clips", 0
                elif len(counts) == 1:
                    status, saved_clips = "Playlist has clips", clips
                elif active in counts:
                    saved_clips = counts[active]
                    status = "Playlist has clips" if saved_clips else "Clips in another arrangement"
                else:
                    status = "Playlist has clips"
                    issue = "Saved arrangement could not be identified"
                if legacy_blocks:
                    clips = None
                    saved_clips = None
    except ValueError as exc:
        issue = str(exc)
    if not version and not issue:
        issue = "FL Studio version was not found"
    return version, title, status, clips, saved_clips, notes, issue
