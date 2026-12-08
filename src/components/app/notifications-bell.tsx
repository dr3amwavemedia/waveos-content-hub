import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bell, Check, CheckCheck, Loader2, RotateCw } from "lucide-react";
import { toast } from "sonner";
import {
  markNotificationsRead,
  notificationQueryKey,
  useNotifications,
  type NotificationScope,
} from "@/hooks/use-content";
import { useActualCurrentUser } from "@/hooks/use-waveos";
import { useImpersonateClient } from "@/hooks/use-impersonation";
import { useWorkspace } from "@/components/app/workspace-context";
import { cn } from "@/lib/utils";

export function NotificationsBell() {
  const { activeWorkspace } = useWorkspace();
  const user = useActualCurrentUser();
  const preview = useImpersonateClient();
  if (!activeWorkspace || !user.data || preview.on || user.data.actingAsStaff) return null;
  const scope = {
    userId: user.data.actualUserId,
    workspaceId: activeWorkspace.id,
    includePersonal: user.data.isStaff && activeWorkspace.role === "staff",
  };
  return <ScopedNotificationsBell key={scope.userId + ":" + scope.workspaceId} scope={scope} />;
}

function ScopedNotificationsBell({ scope }: { scope: NotificationScope }) {
  const container = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const q = useNotifications(scope);
  const queryKey = notificationQueryKey(scope);
  const queryClient = useQueryClient();
  const items = q.data ?? [];
  const unread = items.filter((n) => !n.read_at).length;
  const mark = useMutation({
    mutationFn: (id: string) => markNotificationsRead(scope, id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
    onError: () => toast.error("Notification could not be marked as read."),
  });
  const clearAll = useMutation({
    mutationFn: () => markNotificationsRead(scope),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<typeof items>(queryKey);
      const readAt = new Date().toISOString();
      queryClient.setQueryData<typeof items>(queryKey, (current) =>
        (current ?? []).map((notification) =>
          notification.read_at ? notification : { ...notification, read_at: readAt },
        ),
      );
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(queryKey, context.previous);
    },
    onSuccess: () => toast.success("Notifications marked as read."),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  return (
    <div ref={container} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative z-10 flex h-11 w-11 shrink-0 touch-manipulation items-center justify-center rounded-xl text-muted-foreground hover:bg-elevated hover:text-foreground"
        aria-label="Notifications"
        aria-expanded={open}
        aria-controls="waveos-notifications-panel"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <>
          <div
            id="waveos-notifications-panel"
            role="dialog"
            aria-label="Notifications"
            className="absolute -right-[3.25rem] top-full z-40 mt-2 w-[min(20rem,calc(100vw-1rem))] overflow-hidden rounded-xl border border-border bg-popover shadow-2xl sm:right-0 lg:bottom-full lg:left-0 lg:right-auto lg:top-auto lg:mb-2 lg:mt-0"
          >
            <div className="flex min-h-12 items-center justify-between gap-3 border-b border-border px-3 py-2">
              <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                Notifications
              </span>
              {unread > 0 && (
                <button
                  type="button"
                  disabled={clearAll.isPending}
                  onClick={() => clearAll.mutate()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-primary hover:bg-primary/10 disabled:opacity-60"
                >
                  {clearAll.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCheck className="h-3.5 w-3.5" />
                  )}
                  {clearAll.isPending ? "Clearing…" : "Clear all"}
                </button>
              )}
            </div>
            {clearAll.isError && (
              <p role="alert" className="border-b border-border px-3 py-2 text-xs text-destructive">
                Notifications could not be cleared.
              </p>
            )}
            <div className="max-h-80 overflow-y-auto">
              {q.isError ? (
                <div className="p-5 text-center text-xs text-muted-foreground">
                  <p>Notifications could not be loaded.</p>
                  <button
                    type="button"
                    onClick={() => void q.refetch()}
                    className="mx-auto mt-2 inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 font-semibold text-foreground"
                  >
                    <RotateCw className="h-3.5 w-3.5" /> Try again
                  </button>
                </div>
              ) : q.isPending ? (
                <div className="flex items-center justify-center gap-2 p-6 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading notifications…
                </div>
              ) : items.length === 0 ? (
                <div className="p-6 text-center text-xs text-muted-foreground">
                  You&apos;re all caught up.
                </div>
              ) : (
                items.map((n) => (
                  <button
                    type="button"
                    key={n.id}
                    onClick={() => !n.read_at && mark.mutate(n.id)}
                    className={cn(
                      "flex min-h-12 w-full items-start gap-2 border-b border-border px-3 py-2.5 text-left transition-colors last:border-0 hover:bg-elevated",
                      !n.read_at ? "bg-primary/5" : "",
                    )}
                  >
                    <span
                      className={cn(
                        "mt-1 h-1.5 w-1.5 shrink-0 rounded-full",
                        n.read_at ? "bg-muted" : "bg-primary",
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">{n.title}</div>
                      {n.body && (
                        <div className="line-clamp-2 text-xs text-muted-foreground">{n.body}</div>
                      )}
                      <div className="mt-1 text-[10px] uppercase tracking-widest text-muted-foreground">
                        {new Date(n.created_at).toLocaleString()}
                      </div>
                    </div>
                    {n.read_at && <Check className="h-3 w-3 text-muted-foreground" />}
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
