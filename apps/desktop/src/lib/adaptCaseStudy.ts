type Source = {
  title: string;
  description: string;
  body: string;
  photos: Array<{ job_file_id: string | null; alt: string }>;
};
type Selection = { id: string; alt: string };

// The job editor and Blog Posts can have different covers and photo orders.
// Never add a marketing photo to a private draft without an explicit selection.
export function adaptDraft(source: Source, selected: Selection[]) {
  const body = source.body.replace(/^\[\[photo:(\d+)\]\]$/gm, (_, n: string) => {
    const original = source.photos[Number(n) - 1];
    const index = selected.findIndex(p => p.id === original?.job_file_id);
    return index > 0 ? "[[photo:" + (index + 1) + "]]" : "";
  }).replace(/\n{3,}/g, "\n\n").trim();
  return {
    title: source.title,
    description: source.description,
    body,
    photos: selected.map(p => ({
      id: p.id,
      alt: p.alt.trim() ? p.alt : (source.photos.find(s => s.job_file_id === p.id)?.alt ?? "").slice(0, 180),
    })),
  };
}
