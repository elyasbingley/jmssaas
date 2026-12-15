// Work on one browser-decoded bitmap at a time. No writes to the job's bucket.
export function webSize(width: number, height: number, limit = 1600) {
  const scale = Math.min(1, limit / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))] as const;
}

export async function webPhoto(url: string) {
  const response = await fetch(url, { referrerPolicy: "no-referrer" });
  if (!response.ok) throw new Error("Photo unavailable");
  const bitmap = await createImageBitmap(await response.blob(), { imageOrientation: "from-image" });
  const canvas = document.createElement("canvas");
  try {
    for (const limit of [1600, 1280, 960, 720]) {
      [canvas.width, canvas.height] = webSize(bitmap.width, bitmap.height, limit);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      ctx.imageSmoothingQuality = "high";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.86, 0.76]) {
        const data = canvas.toDataURL("image/jpeg", quality);
        const prefix = "data:image/jpeg;base64,";
        if (data.startsWith(prefix) && data.length <= 600000) return data.slice(prefix.length);
      }
    }
    throw new Error("Photo too large");
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}
