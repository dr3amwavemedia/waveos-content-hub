import { useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { FrameioProviderFile } from "@/hooks/use-frameio";
import {
  frameioMediaKind,
  matchesFrameioSearch,
  type FrameioKindFilter,
} from "@/lib/frameio-library";

const kindOptions: { value: FrameioKindFilter; label: string }[] = [
  { value: "all", label: "All files" },
  { value: "photo", label: "Photos" },
  { value: "video", label: "Videos" },
  { value: "other", label: "Other files" },
];

export function FrameioPostedBadge() {
  return (
    <span
      className="inline-flex w-fit items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
      title="Used in a post successfully published through WaveOS"
    >
      <Check className="h-3 w-3" aria-hidden="true" /> Posted
    </span>
  );
}

export function FrameioLibrary({
  files,
  query,
  gridClassName,
  renderFile,
}: {
  files: FrameioProviderFile[];
  query?: string;
  gridClassName: string;
  renderFile: (file: FrameioProviderFile) => ReactNode;
}) {
  const [kind, setKind] = useState<FrameioKindFilter>("all");
  const [postedOnly, setPostedOnly] = useState(false);
  const [search, setSearch] = useState("");
  const historyAvailable = files.some((file) => file.posted !== undefined);
  const normalizedQuery = (query ?? search).trim().toLowerCase();
  const filtered = files.filter(
    (file) =>
      (kind === "all" || frameioMediaKind(file.mediaType, file.name) === kind) &&
      (!historyAvailable || !postedOnly || file.posted === true) &&
      matchesFrameioSearch(file, normalizedQuery),
  );

  return (
    <div className="space-y-3">
      {query === undefined && (
        <input
          aria-label="Search Frame.io files"
          placeholder="Search by file or folder name"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="w-full rounded-lg border border-border bg-elevated px-3 py-2 text-sm outline-none focus:border-primary/60 sm:max-w-sm"
        />
      )}
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Filter Frame.io files"
      >
        {kindOptions.map(({ value, label }) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={kind === value ? "secondary" : "outline"}
            aria-pressed={kind === value}
            onClick={() => setKind(value)}
          >
            {label}
          </Button>
        ))}
        {historyAvailable && (
          <Button
            type="button"
            size="sm"
            variant={postedOnly ? "secondary" : "outline"}
            aria-pressed={postedOnly}
            onClick={() => setPostedOnly((current) => !current)}
          >
            Posted only
          </Button>
        )}
      </div>
      {files.length > 0 && !historyAvailable && (
        <p className="text-xs text-muted-foreground">WaveOS posting history is unavailable.</p>
      )}
      <p className="text-xs text-muted-foreground" role="status">
        {filtered.length} of {files.length} files
        {historyAvailable && postedOnly && " · Published through WaveOS"}
      </p>
      {filtered.length ? (
        <div className={gridClassName}>{filtered.map(renderFile)}</div>
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {files.length ? "No files match these filters." : "This Frame.io share has no files."}
        </p>
      )}
    </div>
  );
}
