import { useEffect, useRef, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useImpersonateClient } from "@/hooks/use-impersonation";
import { DELIVERY_LOCKED_COPY, DELIVERY_OPEN_PATH } from "@/lib/delivery-access";

/**
 * Opens a delivery through WaveOS instead of linking to the provider. The
 * button knows only the delivery ID: the server checks sign-in, workspace
 * membership and payment at the moment of the click and then forwards to the
 * saved link, so the destination is never present in the page.
 */
export function DeliveryOpenButton({
  deliveryId,
  className,
  style,
  children,
}: {
  deliveryId: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const { on: asClient } = useImpersonateClient();
  const tokenRef = useRef<string | null>(null);
  const tokenInput = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active) tokenRef.current = data.session?.access_token ?? null;
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      tokenRef.current = session?.access_token ?? null;
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    const input = tokenInput.current;
    if (!input) return;
    if (!tokenRef.current) {
      // Session not read yet: fetch it, then submit once.
      event.preventDefault();
      void supabase.auth.getSession().then(({ data }) => {
        tokenRef.current = data.session?.access_token ?? null;
        if (tokenRef.current) formRef.current?.requestSubmit();
      });
      return;
    }
    // The token is placed in the form only for the instant of submission.
    input.value = tokenRef.current;
    window.setTimeout(() => {
      input.value = "";
    }, 0);
  };

  return (
    <form
      ref={formRef}
      method="post"
      action={DELIVERY_OPEN_PATH}
      target="_blank"
      rel="noopener noreferrer"
      onSubmit={onSubmit}
      className="contents"
    >
      <input type="hidden" name="delivery_id" value={deliveryId} />
      <input type="hidden" name="as_client" value={asClient ? "1" : "0"} />
      <input ref={tokenInput} type="hidden" name="access_token" defaultValue="" />
      <button type="submit" className={className} style={style}>
        {children}
      </button>
    </form>
  );
}

export function DeliveryLockedNotice({ className }: { className?: string }) {
  return (
    <p
      role="status"
      className={
        className ??
        "inline-flex w-full items-center justify-center gap-2 rounded-full border border-border bg-elevated px-4 py-2.5 text-sm font-medium text-muted-foreground sm:w-auto"
      }
    >
      <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
      {DELIVERY_LOCKED_COPY}
    </p>
  );
}
