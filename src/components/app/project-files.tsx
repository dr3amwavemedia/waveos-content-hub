import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, Upload } from "lucide-react";
import { useRef } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

const LIMIT = 25 * 1024 * 1024;
const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export function ProjectFiles({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const storage = () => supabase.storage.from("private-project-files");
  const key = ["production", "project-files", projectId];
  const files = useQuery({
    queryKey: key,
    queryFn: async () => {
      const rows = [];
      for (let offset = 0; ; offset += 100) {
        const { data, error } = await storage().list(projectId, {
          offset,
          limit: 100,
          sortBy: { column: "created_at", order: "desc" },
        });
        if (error) throw error;
        rows.push(...data.filter((row) => row.id));
        if (data.length < 100) return rows;
      }
    },
  });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
      const type = CONTENT_TYPES[extension];
      if (
        !type ||
        !file.size ||
        file.size > LIMIT ||
        (file.type && file.type !== type && file.type !== "application/octet-stream")
      ) {
        throw new Error("Choose a PDF or Word document under 25 MB.");
      }
      const safeName = file.name.replace(/[^a-zA-Z0-9._ ()-]/g, "_").slice(-120);
      const { error } = await storage().upload(
        `${projectId}/${crypto.randomUUID()}_${safeName}`,
        file,
        {
          contentType: type,
          upsert: false,
        },
      );
      if (error) throw new Error("The file couldn’t be uploaded. Try again.");
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: key });
      toast.success("File added.");
    },
    onError: (error) => toast.error(error.message),
  });
  const download = useMutation({
    mutationFn: async ({ name, label }: { name: string; label: string }) => {
      const { data, error } = await storage().createSignedUrl(`${projectId}/${name}`, 60, {
        download: label,
      });
      if (error || !data?.signedUrl)
        throw new Error("The download couldn’t be prepared. Try again.");
      window.location.assign(data.signedUrl);
    },
    onError: (error) => toast.error(error.message),
  });

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Files</h3>
        <button
          type="button"
          disabled={upload.isPending}
          onClick={() => input.current?.click()}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-xs font-medium disabled:opacity-60"
        >
          <Upload className="size-4" />{" "}
          {upload.isPending ? "Uploading…" : "Add PDF or Word document"}
        </button>
        <input
          ref={input}
          type="file"
          hidden
          accept=".pdf,.doc,.docx"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) upload.mutate(file);
          }}
        />
      </div>
      {files.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading files…
        </p>
      )}
      {files.isError && (
        <button
          type="button"
          onClick={() => void files.refetch()}
          className="min-h-11 text-sm text-primary"
        >
          Files couldn’t load. Try again
        </button>
      )}
      {files.data?.length === 0 && <p className="text-sm text-muted-foreground">No files yet.</p>}
      {Boolean(files.data?.length) && (
        <ul className="divide-y divide-border">
          {files.data?.map((file) => {
            const label = file.name.replace(/^[0-9a-f-]{36}_/i, "");
            return (
              <li key={file.id}>
                <button
                  type="button"
                  disabled={download.isPending}
                  onClick={() => download.mutate({ name: file.name, label })}
                  className="flex min-h-11 w-full min-w-0 items-center gap-2 text-left text-sm hover:text-primary"
                >
                  <FileText className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  <Download className="size-4 shrink-0" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
