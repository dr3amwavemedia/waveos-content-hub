import { Image, Loader2, Palette, Upload } from "lucide-react";
import { useWorkspaceBrandingEditor } from "@/hooks/use-workspace-branding";

export function ClientBrandingEditor({ workspaceId, workspaceName }: { workspaceId: string; workspaceName: string }) {
  const { branding, accentColor, setAccentColor, pendingLogo, setPendingLogo, save, previewUrl, palette } =
    useWorkspaceBrandingEditor(workspaceId, `${workspaceName} branding updated.`);

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
        <div className="flex items-start gap-3">
          <Palette className="mt-0.5 h-5 w-5 text-primary" />
          <div>
            <h3 className="text-sm font-semibold text-foreground">{workspaceName} workspace identity</h3>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">Add a logo for the client overview and workspace switcher. Choose a color for the water glow.</p>
          </div>
        </div>
      </div>
      <div className="grid gap-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
        <div className="flex h-28 w-28 items-center justify-center overflow-hidden rounded-3xl border border-primary/25 bg-elevated shadow-[var(--shadow-glow)]">
          {previewUrl ? <img src={previewUrl} alt={`${workspaceName} logo preview`} className="h-full w-full object-contain p-3" /> : <Image className="h-8 w-8 text-primary" />}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Client logo</span>
            <span className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-elevated px-4 py-3 text-sm font-medium text-foreground hover:border-primary/40">
              <Upload className="h-4 w-4 text-primary" /> {pendingLogo ? pendingLogo.name : branding.data?.logoPath ? "Replace logo" : "Upload logo"}
            </span>
            <input type="file" disabled={save.isPending} accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => setPendingLogo(event.target.files?.[0] ?? null)} />
          </label>
          <label className="space-y-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Water glow color</span>
            <span className="flex items-center gap-3 rounded-xl border border-border bg-elevated px-3 py-2">
              <input type="color" value={accentColor} onChange={(event) => setAccentColor(event.target.value)} className="h-8 w-10 cursor-pointer rounded border-0 bg-transparent p-0" aria-label="Brand accent color" />
              <input value={accentColor} onChange={(event) => setAccentColor(event.target.value)} maxLength={7} className="min-w-0 flex-1 bg-transparent font-mono text-sm uppercase text-foreground outline-none" aria-label="Brand accent hex value" />
            </span>
            <span className="flex flex-wrap gap-2" aria-label="Suggested brand colors">
              {["#4DB8FF", "#8B5CF6", "#E8B86D", "#F43F5E", "#22C55E", "#F8FAFC"].map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setAccentColor(color)}
                  className="h-7 w-7 rounded-full border border-white/20 ring-offset-2 ring-offset-background transition-transform hover:scale-110 focus:outline-none focus:ring-2 focus:ring-primary"
                  style={{ backgroundColor: color }}
                  aria-label={`Use ${color}`}
                />
              ))}
            </span>
            <span className="block h-9 rounded-md" role="img" aria-label="Water glow preview"
              style={{ background: `radial-gradient(ellipse at 75% 0%, ${palette.primary}, #031125 75%)` }}
            />
          </label>
        </div>
      </div>
      <div className="flex justify-end border-t border-border pt-4">
        <button type="button" onClick={() => save.mutate()} disabled={save.isPending || branding.isLoading} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
          {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Save client branding
        </button>
      </div>
      <p className="text-right text-xs text-muted-foreground">Save to use this water glow on every device.</p>
    </div>
  );
}
