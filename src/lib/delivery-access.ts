// Client-safe rules for the gated delivery open path. This module has no
// imports so the server route, the portal UI and the unit tests share it.

export const DELIVERY_LOCKED_COPY = "Locked until invoice is paid in full.";
export const DELIVERY_PAY_TO_OPEN_COPY =
  "Pay the remaining invoice balance to open the full delivery. It unlocks automatically as soon as payment is complete.";
export const DELIVERY_OPEN_PATH = "/api/deliveries/open";

/** A delivery as the portal receives it: the stored link is never included. */
export type ClientDelivery = {
  id: string;
  workspace_id: string;
  title: string;
  description: string | null;
  kind: "photos" | "videos" | "reels" | "graphics" | "documents" | "link" | "other";
  delivered_at: string;
  is_pinned: boolean;
  updated_at: string;
  locked: boolean;
  has_link: boolean;
  link_host: string | null;
};

// Providers Dream Wave Media delivers through. A stored link on any other host
// is refused, so the open path can never forward to an arbitrary address.
const ALLOWED_DELIVERY_HOSTS = [
  "f.io",
  "frame.io",
  "pixieset.com",
  "bloom.io",
  "aftershoot.com",
  "drive.google.com",
  "docs.google.com",
  "photos.google.com",
  "photos.app.goo.gl",
  "dropbox.com",
  "vimeo.com",
  "youtube.com",
  "youtu.be",
  "dwmsrq.com",
  "dreamwavemedia.co",
] as const;

export function isAllowedDeliveryHost(host: string | null | undefined): boolean {
  const value = (host ?? "").trim().toLowerCase().replace(/\.$/, "");
  if (!value) return false;
  return ALLOWED_DELIVERY_HOSTS.some((allowed) => value === allowed || value.endsWith(`.${allowed}`));
}

/**
 * Returns the normalized destination when a stored link is safe to redirect
 * to, otherwise null. Only https links on an allowlisted provider host with no
 * embedded credentials and the default port pass.
 */
export function safeDeliveryDestination(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || /[\s\\\u0000-\u001f]/.test(trimmed)) return null;
  if (!/^https:\/\//i.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  if (!isAllowedDeliveryHost(parsed.hostname)) return null;
  return parsed.toString();
}

export function deliveryProviderLabel(host: string | null | undefined): string {
  const value = (host ?? "").replace(/^www\./, "");
  if (!value) return "External link";
  if (value === "f.io" || value.includes("frame.io")) return "Frame.io";
  if (value.includes("pixieset")) return "Pixieset";
  if (value.includes("bloom.io")) return "Bloom.io";
  if (value.includes("drive.google")) return "Google Drive";
  if (value.includes("dropbox")) return "Dropbox";
  if (value.includes("vimeo")) return "Vimeo";
  if (value.includes("youtube") || value.includes("youtu.be")) return "YouTube";
  return value;
}

export function isDownloadDeliveryHost(host: string | null | undefined): boolean {
  return /pixieset|drive\.google|dropbox/i.test(host ?? "");
}

/** True when the portal may offer the open button for this delivery. */
export function canOpenDelivery(
  delivery: Pick<ClientDelivery, "locked" | "has_link" | "link_host"> | null | undefined,
): boolean {
  return !!delivery && !delivery.locked && delivery.has_link && isAllowedDeliveryHost(delivery.link_host);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DeliveryOpenLookup = { status: string; url: string | null };

export type DeliveryOpenDecision =
  | { outcome: "redirect"; status: 303; location: string }
  | {
      outcome: "invalid" | "unauthenticated" | "not_found" | "locked" | "unavailable";
      status: 400 | 401 | 404 | 423 | 422;
    };

export type DeliveryOpenDeps = {
  /** Resolves the signed-in user for a token, or null when it is not valid. */
  verify: (accessToken: string) => Promise<{ userId: string } | null>;
  /** Reads the live membership and payment state for this user and delivery. */
  lookup: (input: {
    accessToken: string;
    userId: string;
    deliveryId: string;
    asClient: boolean;
  }) => Promise<DeliveryOpenLookup | null>;
};

/**
 * The whole decision for one click. Every call re-reads the live state through
 * `lookup`; a destination is produced only for status "ok" and only after the
 * allowlist check, so no caller-supplied value can become the redirect target.
 */
export async function decideDeliveryOpen(
  input: { deliveryId: unknown; accessToken: unknown; asClient: boolean },
  deps: DeliveryOpenDeps,
): Promise<DeliveryOpenDecision> {
  const deliveryId = typeof input.deliveryId === "string" ? input.deliveryId.trim() : "";
  if (!UUID.test(deliveryId)) return { outcome: "invalid", status: 400 };
  const accessToken = typeof input.accessToken === "string" ? input.accessToken.trim() : "";
  if (!accessToken || accessToken.split(".").length !== 3)
    return { outcome: "unauthenticated", status: 401 };
  const user = await deps.verify(accessToken);
  if (!user?.userId) return { outcome: "unauthenticated", status: 401 };
  const found = await deps.lookup({
    accessToken,
    userId: user.userId,
    deliveryId,
    asClient: input.asClient,
  });
  if (!found || found.status === "not_found") return { outcome: "not_found", status: 404 };
  if (found.status === "unauthenticated") return { outcome: "unauthenticated", status: 401 };
  if (found.status === "locked") return { outcome: "locked", status: 423 };
  if (found.status !== "ok") return { outcome: "unavailable", status: 422 };
  const location = safeDeliveryDestination(found.url);
  if (!location) return { outcome: "unavailable", status: 422 };
  return { outcome: "redirect", status: 303, location };
}

const OPEN_MESSAGES: Record<Exclude<DeliveryOpenDecision["outcome"], "redirect">, [string, string]> = {
  invalid: ["This delivery link isn’t valid", "Return to WaveOS and open the delivery again."],
  unauthenticated: [
    "Please sign in again",
    "Your session has ended. Return to WaveOS, sign in and open the delivery again.",
  ],
  not_found: [
    "Delivery not found",
    "This delivery isn’t available to your account. Return to WaveOS to see your content.",
  ],
  locked: [
    "This delivery is locked",
    `${DELIVERY_LOCKED_COPY} It unlocks automatically as soon as payment is complete.`,
  ],
  unavailable: [
    "This delivery can’t be opened",
    "The saved link isn’t one WaveOS can open. Please contact Dream Wave Media.",
  ],
};

/** Static page for a refused open. It never contains the destination. */
export function deliveryOpenMessagePage(
  outcome: Exclude<DeliveryOpenDecision["outcome"], "redirect">,
): string {
  const [title, body] = OPEN_MESSAGES[outcome];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} — WaveOS</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1220;color:#e8eef7;font:16px/1.5 system-ui,sans-serif}main{max-width:28rem;padding:2rem;text-align:center}h1{font-size:1.4rem;margin:0 0 .75rem}p{margin:0 0 1.5rem;color:#a9b7cc}a{display:inline-block;padding:.7rem 1.4rem;border-radius:999px;background:#3b82f6;color:#fff;text-decoration:none;font-weight:600}</style></head><body><main><h1>${title}</h1><p>${body}</p><a href="/deliveries">Back to WaveOS</a></main></body></html>`;
}
