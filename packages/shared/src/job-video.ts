// Persist only the video identifier. Never copy tracking parameters or embed HTML.
export function jobVideoId(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  const match = raw.match(/^(?:https?:\/\/)?(?:(?:www|m|music)\.)?(?:youtu\.be\/|youtube\.com\/(?:shorts\/|embed\/|watch\?(?:[^#\s&]+&)*?v=))([a-zA-Z0-9_-]{11})\/?(?:[?#&][^\s]*)?$/i);
  return match?.[1] ?? null;
}

export function jobVideoUrl(id?: string | null) {
  return id ? "https://www.youtube.com/shorts/" + id : "";
}
