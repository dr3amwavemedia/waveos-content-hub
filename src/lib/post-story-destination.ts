export const STORY_PLATFORMS = ["instagram", "facebook"];

export function alsoPublishStory(metadata: unknown) {
  return Boolean(
    metadata &&
    typeof metadata === "object" &&
    "alsoPublishToStory" in metadata &&
    metadata.alsoPublishToStory === true,
  );
}

export function isStoryDestination(snapshot: unknown) {
  if (
    !snapshot ||
    typeof snapshot !== "object" ||
    !("platforms" in snapshot) ||
    !Array.isArray(snapshot.platforms)
  )
    return false;
  return snapshot.platforms.some(
    (platform) => platform?.platformSpecificData?.contentType === "story",
  );
}
