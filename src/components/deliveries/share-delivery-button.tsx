import { useState, type CSSProperties } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Loader2, Mail, MessageSquare, Share2 } from "lucide-react";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { createDeliveryReviewLink } from "@/lib/delivery-share.functions";
import {
  REVIEW_LINK_DAYS,
  canShareDelivery,
  defaultShareMessage,
  mailtoShareHref,
  reviewLinkUrl,
  shareReviewLink,
  smsShareHref,
} from "@/lib/delivery-share";

/**
 * Share delivery, for Dream Wave Media client workspaces only. It appears only
 * for an open delivery and shares a WaveOS review link, never the provider's
 * address. Pass deliveryId null for the workspace's assigned Frame.io share.
 */
export function ShareDeliveryButton({
  deliveryId,
  title,
  locked,
  canOpen,
  className,
  style,
}: {
  deliveryId: string | null;
  title: string;
  locked: boolean;
  canOpen: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const { activeWorkspace } = useWorkspace();
  const createLink = useServerFn(createDeliveryReviewLink);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [url, setUrl] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () =>
      createLink({ data: { workspaceId: activeWorkspace!.id, deliveryId } }),
    onSuccess: (link) => setUrl(reviewLinkUrl(window.location.origin, link.token)),
  });

  if (
    !activeWorkspace ||
    !canShareDelivery({ dataSource: activeWorkspace.data_source, locked, canOpen })
  )
    return null;

  const start = () => {
    setMessage(defaultShareMessage({ title, businessName: activeWorkspace.name }));
    setUrl(null);
    setOpen(true);
    // The link is ready before the person taps Share, so the device share
    // sheet opens straight from their tap.
    create.mutate();
  };
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const share = async (native: boolean) => {
    if (!url) return;
    const result = await shareReviewLink(
      {
        share: native && canNativeShare ? (data) => navigator.share(data) : undefined,
        writeText: navigator.clipboard?.writeText
          ? (text) => navigator.clipboard.writeText(text)
          : undefined,
      },
      { title, message, url },
    );
    if (result === "copied") toast.success("Review link and message copied.");
    else if (result === "unavailable")
      toast.error("Copying isn't available here. Select the link below and copy it.");
  };

  return (
    <>
      <button
        type="button"
        onClick={start}
        style={style}
        className={
          className ??
          "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-border px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-elevated sm:w-auto"
        }
      >
        <Share2 className="h-4 w-4" /> Share delivery
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] w-[calc(100vw-2rem)] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Share “{title}”</DialogTitle>
            <DialogDescription>
              Anyone with this private review link can view the delivery for {REVIEW_LINK_DAYS}{" "}
              days. They don’t need a WaveOS account.
            </DialogDescription>
          </DialogHeader>
          <div className="min-w-0 space-y-3">
            <label className="block text-sm font-medium" htmlFor="share-delivery-message">
              Message
            </label>
            <Textarea
              id="share-delivery-message"
              rows={4}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
            />
            {create.isPending ? (
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Creating your review link…
              </p>
            ) : create.isError ? (
              <div role="alert" className="space-y-2 text-sm">
                <p>{create.error instanceof Error ? create.error.message : "The link couldn't be created."}</p>
                <Button variant="outline" size="sm" onClick={() => create.mutate()}>
                  Try again
                </Button>
              </div>
            ) : url ? (
              <>
                <input
                  readOnly
                  aria-label="Review link"
                  value={url}
                  onFocus={(event) => event.currentTarget.select()}
                  className="w-full min-w-0 rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-foreground"
                />
                <div className="grid grid-cols-2 gap-2">
                  {canNativeShare && (
                    <Button className="col-span-2 min-h-11" onClick={() => void share(true)}>
                      <Share2 className="size-4" /> Share…
                    </Button>
                  )}
                  <Button
                    variant={canNativeShare ? "outline" : "default"}
                    className="col-span-2 min-h-11"
                    onClick={() => void share(false)}
                  >
                    <Copy className="size-4" /> Copy link
                  </Button>
                  <Button variant="outline" className="min-h-11" asChild>
                    <a href={mailtoShareHref(`${title} — review link`, message, url)}>
                      <Mail className="size-4" /> Email
                    </a>
                  </Button>
                  <Button variant="outline" className="min-h-11" asChild>
                    <a href={smsShareHref(message, url)}>
                      <MessageSquare className="size-4" /> Text
                    </a>
                  </Button>
                </div>
              </>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
