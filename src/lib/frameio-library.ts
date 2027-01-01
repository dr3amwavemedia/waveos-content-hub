export type FrameioMediaKind = "photo" | "video" | "other";
export type FrameioKindFilter = "all" | FrameioMediaKind;

export function frameioMediaKind(mediaType: string, name: string): FrameioMediaKind {
  const type = mediaType.toLowerCase();
  if (type.startsWith("image/")) return "photo";
  if (type.startsWith("video/")) return "video";
  if (!type || type === "application/octet-stream") {
    if (/\.(avif|gif|heic|heif|jpe?g|png|tiff?|webp)$/i.test(name)) return "photo";
    if (/\.(avi|m4v|mkv|mov|mp4|mpe?g|webm)$/i.test(name)) return "video";
  }
  return "other";
}

export function matchesFrameioSearch(
  file: { name: string; folderPath: string[] },
  normalizedQuery: string,
) {
  return (
    !normalizedQuery ||
    [...file.folderPath, file.name].join(" / ").toLowerCase().includes(normalizedQuery)
  );
}

export function publishedMediaIds(snapshotIds: unknown, linkedIds: string[] | null | undefined) {
  // Older attempts predate media snapshots and use their linked post's media.
  return Array.isArray(snapshotIds)
    ? snapshotIds.filter((id): id is string => typeof id === "string")
    : (linkedIds ?? []);
}
