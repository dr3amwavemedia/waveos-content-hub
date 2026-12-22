import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  decideDeliveryOpen,
  deliveryOpenMessagePage,
  type DeliveryOpenDecision,
} from "@/lib/delivery-access";

const PRIVATE_HEADERS = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex",
} as const;

function refuse(outcome: Exclude<DeliveryOpenDecision["outcome"], "redirect">, status: number) {
  return new Response(deliveryOpenMessagePage(outcome), {
    status,
    headers: { ...PRIVATE_HEADERS, "Content-Type": "text/html; charset=utf-8" },
  });
}

// The portal posts here from a same-origin form, so the session token travels
// in the request body and never in a URL. Every click re-reads membership and
// payment state; the destination comes only from the stored delivery row.
export const Route = createFileRoute("/api/deliveries/open")({
  server: {
    handlers: {
      GET: async () =>
        new Response(null, { status: 303, headers: { ...PRIVATE_HEADERS, Location: "/deliveries" } }),
      POST: async ({ request }) => {
        const form = await request.formData().catch(() => null);
        if (!form) return refuse("invalid", 400);

        const supabaseUrl = process.env["SUPABASE_URL"];
        const supabaseKey = process.env["SUPABASE_PUBLISHABLE_KEY"];
        if (!supabaseUrl || !supabaseKey) return refuse("unavailable", 422);

        const userDb = (token: string) =>
          createClient<Database>(supabaseUrl, supabaseKey, {
            global: { headers: { Authorization: `Bearer ${token}` } },
            auth: { persistSession: false, autoRefreshToken: false, storage: undefined },
          });

        const decision = await decideDeliveryOpen(
          {
            deliveryId: form.get("delivery_id"),
            accessToken: form.get("access_token"),
            asClient: form.get("as_client") === "1",
          },
          {
            verify: async (token) => {
              const { data, error } = await userDb(token).auth.getUser(token);
              return error || !data.user ? null : { userId: data.user.id };
            },
            lookup: async ({ accessToken, deliveryId, asClient }) => {
              const { data, error } = await userDb(accessToken).rpc("open_client_delivery", {
                _delivery_id: deliveryId,
                _as_client: asClient,
              });
              if (error) {
                console.error("[deliveries.open] lookup failed", error.code);
                return { status: "error", url: null };
              }
              const row = data?.[0];
              return row ? { status: row.status, url: row.url } : null;
            },
          },
        );

        if (decision.outcome !== "redirect") return refuse(decision.outcome, decision.status);
        return new Response(null, {
          status: 303,
          headers: { ...PRIVATE_HEADERS, Location: decision.location },
        });
      },
    },
  },
});
