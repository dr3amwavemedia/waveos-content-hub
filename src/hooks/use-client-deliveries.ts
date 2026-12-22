import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useImpersonateClient } from "@/hooks/use-impersonation";
import type { ClientDelivery } from "@/lib/delivery-access";

/**
 * Deliveries for the client portal. Rows come from the sanitized list, so the
 * stored link never reaches the browser, and View as Client is answered the
 * way the client's own account would be. While anything is locked the list is
 * re-read regularly and whenever the tab regains focus, so it opens up shortly
 * after the invoice is paid without anyone flipping a switch.
 */
export function useClientDeliveries(workspaceId: string | undefined, enabled = true) {
  const { on: asClient } = useImpersonateClient();
  return useQuery({
    queryKey: ["your-content", "deliveries", workspaceId, asClient],
    enabled: !!workspaceId && enabled,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchInterval: (query) =>
      (query.state.data ?? []).some((delivery) => delivery.locked) ? 20_000 : false,
    queryFn: async (): Promise<ClientDelivery[]> => {
      const { data, error } = await supabase.rpc("list_client_deliveries", {
        _workspace_id: workspaceId!,
        _as_client: asClient,
      });
      if (error) throw error;
      return (data ?? []) as ClientDelivery[];
    },
  });
}
