import { z } from "zod";

export const AGENT_PROFILE_WORKFLOW = "my-agent-profile";

export const agentProfileMemory = z.object({
  goals: z.string().trim().max(600),
  preferences: z.string().trim().max(600),
});

export type AgentProfileMemory = z.infer<typeof agentProfileMemory>;

export function agentConversationKey(userId: string, workspaceId: string) {
  return `waveos.assist.profile.${userId}.${workspaceId}`;
}
