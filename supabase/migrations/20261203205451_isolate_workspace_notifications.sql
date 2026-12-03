-- Retain the existing recipient-only policies and require current access to
-- the original, non-archived workspace for scoped notifications.
CREATE POLICY "notifications require current account access"
ON public.notifications AS RESTRICTIVE FOR ALL TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND (
    workspace_id IS NULL
    OR EXISTS (
      SELECT 1 FROM public.workspaces AS workspace
      WHERE workspace.id = notifications.workspace_id
        AND NOT workspace.is_archived
    )
  )
)
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND (
    workspace_id IS NULL
    OR EXISTS (
      SELECT 1 FROM public.workspaces AS workspace
      WHERE workspace.id = notifications.workspace_id
        AND NOT workspace.is_archived
    )
  )
);

REVOKE UPDATE ON public.notifications FROM authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;
