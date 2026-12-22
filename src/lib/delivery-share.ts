// Dream Wave Media guest review links: client-safe rules shared by the server,
// the portal and the unit tests. The only import is the delivery host allowlist.
import { safeDeliveryDestination } from "./delivery-access.ts";

export const REVIEW_LINK_DAYS = 30;
export const REVIEW_LINK_PATH = "/review";
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

/** 256 bits from the platform's secure random source, URL-safe. */
export function generateReviewToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function isReviewTokenShape(token: unknown): token is string {
  return typeof token === "string" && TOKEN_SHAPE.test(token);
}

/** Only this hash is stored; a database reader cannot rebuild a working link. */
export async function hashReviewToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function reviewLinkExpiry(now: number, days = REVIEW_LINK_DAYS): string {
  return new Date(now + days * 86_400_000).toISOString();
}

export function reviewLinkUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}${REVIEW_LINK_PATH}/${token}`;
}

export type ReviewLinkRow = {
  id: string;
  workspace_id: string;
  delivery_id: string | null;
  expires_at: string;
  revoked_at: string | null;
};

/** Live state of what a link points to, read at the moment of the request. */
export type ReviewTarget = {
  dataSource: string;
  businessName: string | null;
  title: string;
  /** Stored provider link. It only ever leaves the server as a redirect. */
  url: string | null;
  /** True while an unpaid invoice holds the delivery. */
  blocked: boolean;
};

export type ReviewDenial =
  "invalid" | "not_found" | "revoked" | "expired" | "invalid_target" | "locked" | "unsafe";

export type ReviewDecision =
  | { outcome: "ok"; linkId: string; title: string; businessName: string | null; location: string }
  | { outcome: "unavailable"; reason: ReviewDenial };

export type ReviewDeps = {
  findByHash: (tokenHash: string) => Promise<ReviewLinkRow | null>;
  loadTarget: (link: ReviewLinkRow) => Promise<ReviewTarget | null>;
};

/**
 * The whole decision for one guest request. Nothing is cached: revocation,
 * expiry, the workspace, the delivery and the payment hold are all re-read, so
 * a link stops working the moment any of them changes.
 */
export async function decideReviewLink(
  token: unknown,
  deps: ReviewDeps,
  now: number = Date.now(),
): Promise<ReviewDecision> {
  const deny = (reason: ReviewDenial): ReviewDecision => ({ outcome: "unavailable", reason });
  if (!isReviewTokenShape(token)) return deny("invalid");
  const link = await deps.findByHash(await hashReviewToken(token));
  if (!link) return deny("not_found");
  if (link.revoked_at) return deny("revoked");
  const expires = Date.parse(link.expires_at);
  if (!Number.isFinite(expires) || expires <= now) return deny("expired");
  const target = await deps.loadTarget(link);
  // Review links exist only for Dream Wave Media managed client workspaces.
  if (!target || target.dataSource !== "client_data") return deny("invalid_target");
  if (target.blocked) return deny("locked");
  const location = safeDeliveryDestination(target.url);
  if (!location) return deny("unsafe");
  return {
    outcome: "ok",
    linkId: link.id,
    title: target.title,
    businessName: target.businessName,
    location,
  };
}

/** Sharing is offered only for an open delivery in a DWM client workspace. */
export function canShareDelivery(input: {
  dataSource: string | null | undefined;
  locked: boolean;
  canOpen: boolean;
}): boolean {
  return input.dataSource === "client_data" && !input.locked && input.canOpen;
}

export function defaultShareMessage(input: { title: string; businessName?: string | null }): string {
  const from = input.businessName?.trim() ? ` from ${input.businessName.trim()}` : "";
  return `Hi! I'd love your feedback on "${input.title.trim()}"${from}, produced by Dream Wave Media. Use the private review link below to take a look.`;
}

export function shareText(message: string, url: string): string {
  const body = message.trim();
  return body ? `${body}\n\n${url}` : url;
}

export function mailtoShareHref(subject: string, message: string, url: string): string {
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(shareText(message, url))}`;
}

export function smsShareHref(message: string, url: string): string {
  return `sms:?&body=${encodeURIComponent(shareText(message, url))}`;
}

export type ShareEnvironment = {
  share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
  writeText?: (text: string) => Promise<void>;
};

/** Native share sheet first; Copy link when it is missing or fails. */
export async function shareReviewLink(
  env: ShareEnvironment,
  input: { title: string; message: string; url: string },
): Promise<"shared" | "copied" | "cancelled" | "unavailable"> {
  if (env.share) {
    try {
      await env.share({ title: input.title, text: input.message.trim(), url: input.url });
      return "shared";
    } catch (error) {
      if ((error as { name?: string } | null)?.name === "AbortError") return "cancelled";
    }
  }
  if (env.writeText) {
    try {
      await env.writeText(shareText(input.message, input.url));
      return "copied";
    } catch {
      return "unavailable";
    }
  }
  return "unavailable";
}

const REVIEW_PAGE_STYLE =
  "body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1220;color:#e8eef7;font:16px/1.5 system-ui,sans-serif}main{max-width:28rem;padding:2rem;text-align:center}h1{font-size:1.4rem;margin:0 0 .75rem}p{margin:0;color:#a9b7cc}";

/** One page for every refusal, so a guest learns nothing about the reason. */
export function reviewUnavailablePage(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>Review link unavailable — Dream Wave Media</title><style>${REVIEW_PAGE_STYLE}</style></head><body><main><h1>${REVIEW_UNAVAILABLE_TITLE}</h1><p>${REVIEW_UNAVAILABLE_BODY}</p></main></body></html>`;
}

export const REVIEW_UNAVAILABLE_TITLE = "This review link isn’t available";
export const REVIEW_UNAVAILABLE_BODY =
  "It may have expired or been turned off. Ask the person who shared it for a new link.";
