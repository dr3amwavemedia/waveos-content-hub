import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Loader2 } from "lucide-react";
import { WaveLogo } from "@/components/branding/wave-logo";
import { getDeliveryReview } from "@/lib/delivery-share.functions";
import {
  REVIEW_UNAVAILABLE_BODY,
  REVIEW_UNAVAILABLE_TITLE,
  reviewUnavailablePage,
} from "@/lib/delivery-share";

const PRIVATE_HEADERS = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex",
} as const;

// Guest review page for Dream Wave Media deliveries. Loading the page never
// reveals or follows the provider link, so link previews in Mail or Messages
// see only this page. The guest presses the button, and the server re-checks
// revocation, expiry and the payment hold before forwarding.
export const Route = createFileRoute("/review/$token")({
  component: ReviewPage,
  head: () => ({
    meta: [
      { title: "Shared delivery — Dream Wave Media" },
      { name: "robots", content: "noindex,nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  server: {
    handlers: {
      POST: async ({ params }) => {
        const { resolveReviewLink, recordReviewOpen } = await import(
          "@/lib/delivery-share.server"
        );
        const decision = await resolveReviewLink(params.token);
        if (decision.outcome !== "ok") {
          return new Response(reviewUnavailablePage(), {
            status: 410,
            headers: { ...PRIVATE_HEADERS, "Content-Type": "text/html; charset=utf-8" },
          });
        }
        await recordReviewOpen(decision.linkId).catch(() => undefined);
        return new Response(null, {
          status: 303,
          headers: { ...PRIVATE_HEADERS, Location: decision.location },
        });
      },
    },
  },
});

function ReviewPage() {
  const { token } = Route.useParams();
  const load = useServerFn(getDeliveryReview);
  const review = useQuery({
    queryKey: ["delivery-review", token],
    queryFn: () => load({ data: { token } }),
    staleTime: 0,
    retry: false,
  });

  return (
    <main className="grid min-h-screen place-items-center bg-background px-5 py-10 text-foreground">
      <div className="w-full max-w-md space-y-6 text-center">
        <div className="flex justify-center">
          <WaveLogo />
        </div>
        {review.isLoading ? (
          <p role="status" className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Checking this link…
          </p>
        ) : review.data?.available ? (
          <div className="surface-card space-y-5 p-6 text-left sm:p-8">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-primary">
                Shared for your review
              </p>
              <h1 className="mt-2 break-words text-2xl font-semibold">{review.data.title}</h1>
              {review.data.businessName && (
                <p className="mt-1 text-sm text-muted-foreground">{review.data.businessName}</p>
              )}
            </div>
            <p className="text-sm leading-6 text-muted-foreground">
              Produced by Dream Wave Media. This private link was shared with you to view the
              delivery.
            </p>
            <form method="post" action={`/review/${token}`}>
              <button
                type="submit"
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground hover:brightness-110"
              >
                Open delivery <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>
        ) : (
          <div className="surface-card space-y-2 p-6 sm:p-8">
            <h1 className="text-xl font-semibold">{REVIEW_UNAVAILABLE_TITLE}</h1>
            <p className="text-sm leading-6 text-muted-foreground">{REVIEW_UNAVAILABLE_BODY}</p>
          </div>
        )}
      </div>
    </main>
  );
}
