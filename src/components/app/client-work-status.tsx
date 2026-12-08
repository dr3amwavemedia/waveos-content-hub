import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

export function useClientWorkStatuses() {
  return useQuery({
    queryKey: ["client-work-status"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("workspaces")
        .select("id,client_work_active")
        .eq("data_source", "client_data");
      if (error) throw error;
      return Object.fromEntries(data.map((row) => [row.id, row.client_work_active])) as Record<
        string,
        boolean | undefined
      >;
    },
  });
}

export function ClientWorkStatus({ active }: { active: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
        active ? "bg-success/15 text-success" : "bg-warning/15 text-warning",
      )}
    >
      {active ? "Active" : "Inactive"}
    </span>
  );
}

export function ClientWorkStatusControl({
  workspaceId,
  active,
}: {
  workspaceId: string;
  active: boolean;
}) {
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: async (next: boolean) => {
      const { data, error } = await supabase
        .from("workspaces")
        .update({ client_work_active: next })
        .eq("id", workspaceId)
        .eq("data_source", "client_data")
        .select("id,client_work_active")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: async (row) => {
      await queryClient.cancelQueries({ queryKey: ["client-work-status"] });
      queryClient.setQueryData<Record<string, boolean | undefined>>(
        ["client-work-status"],
        (current) => ({ ...current, [row.id]: row.client_work_active }),
      );
      toast.success(row.client_work_active ? "Client reactivated." : "Client marked inactive.");
      void queryClient.invalidateQueries({ queryKey: ["client-work-status"] });
    },
    onError: () => toast.error("The client status couldn’t be updated. Try again."),
  });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ClientWorkStatus active={active} />
      <button
        type="button"
        disabled={change.isPending}
        onClick={() => change.mutate(!active)}
        className="min-h-11 rounded-lg border border-border px-3 text-xs font-medium hover:bg-elevated disabled:opacity-60"
      >
        {change.isPending ? "Saving…" : active ? "Mark inactive" : "Reactivate client"}
      </button>
    </div>
  );
}
