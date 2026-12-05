"""Create a fictional catalog and synthesized listening copies for the public demo."""

import argparse
from datetime import date, timedelta
import hashlib
import json
import math
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import wave

from mutagen.id3 import ID3, TALB, TIT2, TPE1, TBPM, TKEY

NAMES = ("Harbor at Dusk", "Cotton Signal", "Night Ferry", "Paper Satellites", "Cobalt Room", "After the Rain",
         "Low Tide", "Glass Current", "North Loop", "Still Lights", "Second Horizon", "Ivory Steps", "Soft Voltage",
         "Moss Circuit", "Quiet Avenue", "Blue Linen", "Coastline Tape", "Daybreak Edit", "Northbound", "City in Fog")
ARTISTS = ("Mina Circuit", "Orion Vale", "Studio Example")
ALBUMS = ("Terminal Lights", "Coastal Versions", "Selected Sketches")


def create_audio(path, index, name, artist, album, ffmpeg):
    tempo = 106 + index * 4
    frequency = 138.591 * 2 ** ((index % 5) / 12)
    rate = 22050
    samples = bytearray()
    for frame in range(rate * (15 + index)):
        time = frame / rate
        beat = (time * tempo / 60) % 1
        envelope = math.exp(-4 * beat)
        melody = sum(math.sin(2 * math.pi * frequency * ratio * time) for ratio in (1, 2 ** (3/12), 2 ** (7/12)))
        kick = math.sin(2 * math.pi * (60 + 40 * math.exp(-16 * beat)) * time) * math.exp(-16 * beat)
        samples.extend(struct.pack("<h", int((.13 * melody * envelope + .2 * kick) * 32760)))
    with tempfile.TemporaryDirectory() as scratch:
        wav = Path(scratch) / "tone.wav"
        with wave.open(str(wav), "wb") as output:
            output.setparams((1, 2, rate, 0, "NONE", "not compressed"))
            output.writeframes(samples)
        subprocess.run([ffmpeg, "-loglevel", "error", "-y", "-i", str(wav), "-q:a", "4", str(path)], check=True)
    tags = ID3()
    for frame_type, value in ((TIT2, name), (TPE1, artist), (TALB, album), (TBPM, str(tempo)), (TKEY, "C# Minor")):
        tags.add(frame_type(encoding=3, text=[value]))
    tags.save(path)


def create(directory):
    demo_audio = directory / "Demo Audio"
    demo_audio.mkdir(parents=True, exist_ok=True)
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise SystemExit("Install FFmpeg to generate the demo listening copies.")
    roots = [r"D:\Demo Studio\Projects", r"E:\Archive\Sessions", r"D:\Demo Studio\Live Sketches"]
    projects, audio_ids = [], []
    for index, name in enumerate(NAMES):
        day = date(2026, 7, 21) - timedelta(days=index * 4)
        day_label = f"{day} 11:00:00"
        root = roots[index % len(roots)]
        code = f"{day.year} {day.timetuple().tm_yday:03d}"
        file = f"{code} {name}.flp" if index % 3 == 0 else name + ".flp"
        source = root + "\\" + file
        identifier = hashlib.sha256(f"fictional-project-{index}".encode()).hexdigest()
        local = {"path":source,"member":"","role":"Loose file","drive":root[:2],"modified":day_label,"source":True}
        locations = [local]
        if index % 4 == 0:
            locations.append({**local,"path":r"E:\Archive\Sessions" + "\\" + file, "drive":"E:","role":"Backup folder","source":False})
        audio = []
        if index < 12:
            identifier_audio = hashlib.sha256(f"demo-audio-{index}".encode()).hexdigest()[:24]
            audio_ids.append(identifier_audio)
            disk_name = f"demo-{index:02d}.mp3"
            mp3 = demo_audio / disk_name
            artist, album = ARTISTS[index % 3], ALBUMS[index % 3]
            if not mp3.exists():
                create_audio(mp3, index, name, artist, album, ffmpeg)
            audio = [{"id":identifier_audio,"name":name+".mp3","source":root+"\\"+name+".mp3","relative":"",
                      "demoFile":disk_name,"seconds":15+index,"match":"Demo recording","bytes":mp3.stat().st_size}]
        projects.append({"id":identifier,"name":file[:-4],"file":file,"title":name,"source":source,"drive":root[:2],
                         "created":day_label,"modified":day_label,"version":"25.2.5.5319","playlist":"No Playlist clips" if index % 5 == 0 else "Playlist has clips",
                         "clips":0 if index % 5 == 0 else 12+index,"bytes":50000+index*8901,"audio":audio,"locations":locations,
                         "copies":[item["path"] for item in locations],"related":[],"revision":"Mix 2" if index % 6 == 0 else "",
                         "notesPresent":"Yes","relative":"Projects\\"+file,"sampleMp3":[],"nearbyAudioCount":0, "nearbyAudio":[]})
    for index in range(0, 6, 2):
        for a, b in ((index,index+1),(index+1,index)):
            projects[a]["related"].append(projects[b]["id"])
    grouped = []
    for path in roots:
        ids = [p for p in projects if any(loc["path"].startswith(path + "\\") for loc in p["locations"])]
        grouped.append({"path":path,"ids":[p["id"] for p in ids],"files":len(ids),"bytes":sum(p["bytes"] for p in ids),"archives":0})
    drives = [{**row,"path":row["path"][:2]+"\\"} for row in grouped[:2]]
    data = {"default":grouped[0],"drives":drives,"roots":grouped,"folders":grouped,"archives":{}}
    total_flp = sum(p["bytes"] for p in projects)
    total_mp3 = sum(a["bytes"] for p in projects for a in p["audio"])
    metrics = {"projects":len(projects),"withAudio":len(audio_ids),"audioCopies":len(audio_ids),"noPlaylist":sum(p["clips"] == 0 for p in projects),
               "flpBytes":total_flp,"audioBytes":total_mp3,"copyBytes":total_flp+total_mp3}
    state = {"likes":audio_ids[:4],"history":[{"id":audio_ids[i],"played":f"2026-07-{20-i:02d}T16:12:00Z"} for i in range(6)],
             "playlists":[{"id":"blue-hour","name":"Blue Hour","tracks":audio_ids[:5]}, {"id":"mix-review","name":"Mix Review","tracks":audio_ids[6:10]}],
             "tracks":{},"renders":{}}
    notes = {projects[i]["id"]:{"song":"Harbor Sessions","release":"Terminal Lights","kind":"Song","favorite":True} for i in range(2)}
    for filename, payload in (("catalog.json",{"projects":projects,"metrics":metrics,"target":r"E:\FL Demo Library","demo":True}),
                              ("locations.json",data),("library-notes.json",notes),("music-library.json",state)):
        (directory / filename).write_text(json.dumps(payload, ensure_ascii=False, indent=2),encoding="utf-8")
    print("Synthetic demo catalog ready.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, nargs="?", default=Path("demo-data"))
    create(parser.parse_args().directory.resolve())
