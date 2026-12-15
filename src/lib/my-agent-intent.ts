export type CampaignIntent = "create_new" | "review_existing" | null;

/**
 * Campaign requests must distinguish a new record from work on an existing one.
 * A goal after a creation request is part of the brief, not a revision command.
 */
export function campaignIntent(input: string): CampaignIntent {
  const normalized = input.toLowerCase().replace(/\s+/g, " ").trim();
  if (!/\bcampaigns?\b/.test(normalized)) return null;

  const creation =
    /\b(?:create|build|start|make|plan|draft)\s+(?:(?:me|us)\s+)?(?:(?:a|an)\s+)?(?:(?:another|new)\s+)?(?:social\s+media\s+)?campaign\b/.exec(normalized);
  const request = creation ? normalized.slice(0, creation.index) : normalized;
  const existingReference =
    /\b(?:previous|last|latest|current|existing|saved|active|old|earlier|that|this|my)\s+campaign\b/.test(
      request,
    ) || /\bcampaign\s+(?:i|we)\s+(?:made|created|saved|started|worked on)\b/.test(request);
  const revisionRequest =
    /\b(?:check|review|audit|inspect|fix|repair|improve|update|edit|change|revise|continue|resume|finish|optimi[sz]e|diagnose|what(?:'s| is) wrong)\b/.test(
      request,
    );

  if (existingReference || (revisionRequest && (!creation || /\bcampaigns?\b/.test(request)))) {
    return "review_existing";
  }
  if (creation && /\b(?:don['’]t|do not|never|instead of|rather than)(?:\s+\w+){0,2}\s*$/.test(request)) {
    return null;
  }
  return creation || /\b(?:new|another)\s+campaign\b/.test(normalized) ? "create_new" : null;
}
