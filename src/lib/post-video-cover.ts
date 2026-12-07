export type VideoCover = { videoId: string } & (
  { type: "frame"; offsetMs: number } | { type: "image"; assetId: string }
);

export const FRAME_COVER_PLATFORMS = ["instagram"];
export const IMAGE_COVER_PLATFORMS = ["instagram", "facebook", "linkedin", "youtube"];

export function readVideoCover(metadata: unknown, mediaIds: readonly string[]): VideoCover | null {
  if (!metadata || typeof metadata !== "object" || !("videoCover" in metadata)) return null;
  const value = metadata.videoCover;
  if (!value || typeof value !== "object") return null;
  const cover = value as Record<string, unknown>;
  if (mediaIds.length !== 1 || cover.videoId !== mediaIds[0]) return null;
  const videoId = mediaIds[0];
  if (
    cover.type === "frame" &&
    typeof cover.offsetMs === "number" &&
    Number.isSafeInteger(cover.offsetMs) &&
    cover.offsetMs >= 0 &&
    cover.offsetMs <= 86_400_000
  ) {
    return { videoId, type: "frame", offsetMs: cover.offsetMs };
  }
  if (
    cover.type === "image" &&
    typeof cover.assetId === "string" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(cover.assetId)
  ) {
    return { videoId, type: "image", assetId: cover.assetId };
  }
  return null;
}
