INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'private-project-files', 'private-project-files', false, 26214400,
  ARRAY['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Assigned Dream Wave staff add internal project notes"
ON public.project_notes FOR INSERT TO authenticated
WITH CHECK (
  visibility = 'internal' AND author_id = (SELECT auth.uid())
  AND public.is_dream_wave_staff((SELECT auth.uid()))
  AND public.is_project_staff((SELECT auth.uid()), project_id)
);

CREATE POLICY "Assigned Dream Wave staff edit their internal project notes"
ON public.project_notes FOR UPDATE TO authenticated
USING (
  visibility = 'internal' AND author_id = (SELECT auth.uid())
  AND public.is_dream_wave_staff((SELECT auth.uid()))
  AND public.is_project_staff((SELECT auth.uid()), project_id)
)
WITH CHECK (
  visibility = 'internal' AND author_id = (SELECT auth.uid())
  AND public.is_dream_wave_staff((SELECT auth.uid()))
  AND public.is_project_staff((SELECT auth.uid()), project_id)
);

CREATE POLICY "Project staff read private project files"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'private-project-files' AND EXISTS (
    SELECT 1 FROM public.projects p
    WHERE p.id::text = (storage.foldername(name))[1]
      AND (public.has_role((SELECT auth.uid()), 'dream_wave_owner')
        OR (public.is_dream_wave_staff((SELECT auth.uid())) AND public.is_project_staff((SELECT auth.uid()), p.id)))
  )
);

CREATE POLICY "Project staff add private project files"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'private-project-files'
  AND array_length(storage.foldername(name), 1) = 1
  AND EXISTS (
    SELECT 1 FROM public.projects p
    WHERE p.id::text = (storage.foldername(name))[1]
      AND (public.has_role((SELECT auth.uid()), 'dream_wave_owner')
        OR (public.is_dream_wave_staff((SELECT auth.uid())) AND public.is_project_staff((SELECT auth.uid()), p.id)))
  )
);
