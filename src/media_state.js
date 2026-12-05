import { useEffect, useState } from "react";

export function postMedia(request, action, payload) {
  return request(`/api/media/${action}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
}

export function useTrackInfo(track, request) {
  const [result, setResult] = useState(null);
  const id = track?.id;
  useEffect(() => {
    if (!id) return;
    let current = true;
    request(`/api/media/info/${id}`).then(info => { if (current) setResult({ id, info }); })
      .catch(reason => { if (current) setResult({ id, error: reason.message }); });
    return () => { current = false; };
  }, [id, request]);
  return result?.id === id && result ? result : {};
}

export function artworkUrl(track, info, cover) {
  return cover?.url || (cover !== "remove" && info?.cover ? `/api/media/original-cover/${track.id}?v=${encodeURIComponent(info.revision || "")}` : "");
}

export function trackTitle(track, info) {
  return info?.tags.title || track?.projectName || track?.name?.replace(/\.mp3$/i, "") || "No track selected";
}

export function playerTime(seconds) {
  const total = Math.floor(Number.isFinite(seconds) && seconds > 0 ? seconds : 0);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = String(total % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${remainder}` : `${minutes}:${remainder}`;
}
