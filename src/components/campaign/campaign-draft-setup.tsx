import { Button } from "@/components/ui/button";
import { PLATFORM_LABEL } from "@/hooks/use-content";
import type { CampaignManagerController } from "./use-campaign-manager";

const field =
  "min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2 text-base sm:text-sm";

export function CampaignDraftSetup({ controller }: { controller: CampaignManagerController }) {
  const { input, setup, updateSetup, connectedAccounts } = controller;
  return (
    <section aria-label="Campaign setup" className="space-y-3">
      <div aria-label="How to build the campaign" role="group" className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant={setup.mode === "agent" ? "default" : "outline"}
          aria-pressed={setup.mode === "agent"}
          onClick={() => updateSetup({ mode: "agent" })}
        >
          Use my agent
        </Button>
        <Button
          type="button"
          variant={setup.mode === "manual" ? "default" : "outline"}
          aria-pressed={setup.mode === "manual"}
          onClick={() => updateSetup({ mode: "manual" })}
        >
          Build manually
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {setup.mode === "agent"
          ? "Set the goal and choose media, then ask your agent for a direction in Analyze."
          : "Set the goal and choose media, then build the plan in the same draft."}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span>Who should this reach?</span>
          <input
            className={field}
            value={setup.audience}
            maxLength={500}
            onChange={(event) => updateSetup({ audience: event.target.value })}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span>How will you measure success?</span>
          <input
            className={field}
            value={setup.success}
            maxLength={500}
            onChange={(event) => updateSetup({ success: event.target.value })}
          />
        </label>
        {input.platforms.map((platform) => {
          const accounts = connectedAccounts.filter((row) => row.platform === platform);
          if (!accounts.length) return null;
          const saved = setup.accounts[platform] ?? "";
          const label = PLATFORM_LABEL[accounts[0].platform] ?? platform;
          return (
            <label key={platform} className="space-y-1 text-sm">
              <span>{label} account</span>
              <select
                className={field}
                value={saved}
                onChange={(event) =>
                  updateSetup({ accounts: { ...setup.accounts, [platform]: event.target.value } })
                }
              >
                <option value="">Choose when preparing to publish</option>
                {saved && !accounts.some((row) => row.provider_account_id === saved) && (
                  <option value={saved}>Previously selected · disconnected</option>
                )}
                {accounts.map((row) => (
                  <option key={row.id} value={row.provider_account_id!}>
                    {row.display_name ?? row.username ?? label}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      </div>
    </section>
  );
}
