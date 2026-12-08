import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { AGENT_PROFILE_WORKFLOW, agentProfileMemory } from "@/lib/my-agent-profile";

export async function readAgentProfileMemory(
  db: SupabaseClient<Database>,
  workspaceId: string,
  authenticatedUserId: string,
) {
  const { data } = await db
    .from("workflow_drafts")
    .select("payload")
    .eq("workspace_id", workspaceId)
    .eq("user_id", authenticatedUserId)
    .eq("workflow_key", AGENT_PROFILE_WORKFLOW)
    .is("entity_id", null)
    .maybeSingle();
  const profile = agentProfileMemory.safeParse(data?.payload);
  return profile.success ? profile.data : null;
}
