import type { Request } from "@playwright/test";

export const auditAccountName = "Fixture design agency";
export const auditLiveKey = "facebook:fixture-facebook-page:fixture-published-post";
export const auditLiveAccount = "Fixture Facebook";
export const auditDraftId = "00000000-0000-4000-8000-000000000030";
export const auditVideoId = "00000000-0000-4000-8000-000000000031";

export function liveLibraryFixture(removedAt: string | null = null) {
  return {
    accounts: [
      { accountId: "fixture-facebook-page", platform: "facebook", name: auditLiveAccount, hasMore: false },
      { accountId: "fixture-instagram-account", platform: "instagram", name: "Fixture Instagram", hasMore: false },
    ],
    posts: [{
      key: auditLiveKey, platform: "facebook", accountId: "fixture-facebook-page",
      accountName: auditLiveAccount, platformPostId: "fixture-published-post", latePostId: "fixture-provider-post",
      url: "https://example.invalid/post", caption: "Synthetic published post", thumbnailUrl: null, mediaType: "text",
      publishedAt: "2026-12-01T16:00:00Z", source: "zernio", removedAt, verifiedLive: !removedAt, aliases: [],
    }],
    canManage: true, page: 1,
  };
}

export function controlRecords(workspaceId: string, userId: string, projectId: string, mediaDraft = false, videoSource?: string) {
  const accountId = "00000000-0000-4000-8000-000000000021";
  const contactId = "00000000-0000-4000-8000-000000000022";
  const created = "2026-12-01T16:00:00Z";
  const contacts = [
    { id: contactId, account_id: accountId, first_name: "Sample", last_name: "Lead", email: "lead@example.invalid", is_primary: true },
    { id: "fixture-backup-contact", account_id: accountId, first_name: "Sample", last_name: "Coordinator", email: "coordinator@example.invalid", is_primary: false },
  ];
  const tables: Record<string, Record<string, unknown>[]> = {
    vision_decks: [],
    media_folders: [],
    client_forms: [],
    document_templates: [],
    expense_receipts: [],
    client_request_internal_notes: [],
    brand_profiles: [{
      id: "fixture-brand-profile", workspace_id: workspaceId, business_name: "Fixture design agency",
      tone_traits: ["Professional"], default_hashtags: ["#fixture"], onboarding_status: "in_progress",
    }],
    crm_accounts: [{
      id: accountId, business_name: auditAccountName, industry: "Creative services",
      email: "studio@example.invalid", phone: "+12025550123", website: "https://example.invalid",
      city: "Sample City", state: "NY", stage: "qualified", priority: "high",
      interested_services: ["Design"], lead_source: "Referral", assigned_to: userId,
      estimated_value_cents: 150000, linked_workspace_id: workspaceId,
      created_at: created, updated_at: created,
    }],
    crm_contacts: contacts,
    crm_notes: [{ id: "fixture-crm-note", account_id: accountId, body: "Synthetic proposal notes", author_id: userId, created_at: created }],
    crm_tasks: [{ id: "fixture-crm-task", account_id: accountId, title: "Review sample proposal", priority: "normal", status: "open", assigned_to: userId, due_at: created }],
    crm_activities: [{ id: "fixture-crm-activity", account_id: accountId, activity_type: "note", title: "Sample activity", description: "Synthetic activity", created_at: created }],
    client_deliveries: [{
      id: "fixture-client-delivery", workspace_id: workspaceId, title: "Sample approved media",
      kind: "link", url: "https://example.invalid/media", description: "Synthetic delivery",
      delivered_at: created, is_pinned: false,
    }],
    client_contracts: [{
      id: "fixture-client-contract", workspace_id: workspaceId, title: "Sample agreement",
      provider: "other", hosted_url: "https://example.invalid/agreement", status: "sent",
      signer_email: "signer@example.invalid", published_at: created, created_at: created, contract_data: {},
    }],
    projects: [{
      id: projectId, workspace_id: workspaceId, name: "Fixture project", status: "draft", project_type: "one_time",
      is_active: true, client_visible: true, published_at: created, created_at: created,
    }],
    project_staff_assignments: [{ project_id: projectId, user_id: userId }],
    project_milestones: [{
      id: "fixture-project-milestone", project_id: projectId, title: "Sample production review",
      status: "pending", due_at: created, is_active: true, sort_order: 0,
    }],
  };
  let sequence = 0;
  if (mediaDraft) {
    tables.content_items = [{
      id: auditDraftId, workspace_id: workspaceId, status: "draft", title: "Fixture video draft",
      primary_caption: "Synthetic caption", media_asset_ids: [auditVideoId], metadata: {},
      created_at: created, updated_at: created,
    }];
    tables.post_variants = [{
      id: "fixture-variant", content_item_id: auditDraftId, workspace_id: workspaceId,
      platform: "instagram", enabled: true, platform_options: {}, caption: "Synthetic caption",
    }];
    tables.media_assets = [{
      id: auditVideoId, workspace_id: workspaceId, name: videoSource ? "Fixture playable clip" : "Fixture unavailable clip",
      source_provider: "waveos", source_web_url: videoSource ?? "data:video/webm;base64,AA==", mime_type: "video/mp4",
      width: 1080, height: 1920, duration_seconds: 3, size_bytes: 1, tags: [], source_metadata: {},
      created_at: created, folder_id: null, archived_at: null,
    }];
  }
  return (request: Request, url: URL, table: string, single: boolean) => {
    if (table === "rpc/set_crm_primary_contact" && request.method() === "POST") {
      const { _account_id, _contact_id } = request.postDataJSON();
      const accountContacts = tables.crm_contacts.filter((row) => row.account_id === _account_id);
      const target = accountContacts.find((row) => row.id === _contact_id);
      if (!target) throw new Error("Unexpected primary contact target in the audit fixture");
      for (const row of accountContacts) row.is_primary = row === target;
      return null;
    }
    if (table === "rpc/create_crm_lead_with_contact" && request.method() === "POST") {
      const { _account_id, _business_name, _first_name, _last_name, _email, _phone, _industry,
        _interested_services, _lead_source, _priority, _estimated_value_cents, _next_follow_up_at } = request.postDataJSON();
      if (!tables.crm_accounts.some((row) => row.id === _account_id)) {
        tables.crm_accounts.push({
          id: _account_id, business_name: _business_name, email: _email, phone: _phone, industry: _industry,
          interested_services: _interested_services, lead_source: _lead_source, priority: _priority,
          estimated_value_cents: _estimated_value_cents, next_follow_up_at: _next_follow_up_at,
          stage: "new_lead", assigned_to: null, country: "US", created_by: userId, created_at: created, updated_at: created,
        });
        tables.crm_contacts.push({
          id: "audit-example-" + ++sequence, account_id: _account_id, first_name: _first_name, last_name: _last_name,
          email: _email, phone: _phone, is_primary: true, created_by: userId, created_at: created, updated_at: created,
        });
      }
      return _account_id as string;
    }
    if (!Object.hasOwn(tables, table)) return undefined;
    const predicate = (row: Record<string, unknown>) => [...url.searchParams].every(([key, value]) => {
      if (value.startsWith("eq.")) return String(row[key]) === value.slice(3);
      if (value.startsWith("neq.")) return String(row[key]) !== value.slice(4);
      if (value === "is.null") return row[key] == null;
      if (value === "not.is.null") return row[key] != null;
      if (value.startsWith("like.")) return String(row[key]).startsWith(value.slice(5).replace(/%$/, ""));
      if (value.startsWith("ilike.")) return String(row[key]).toLowerCase().includes(value.slice(6).replace(/^%|%$/g, "").toLowerCase());
      if (value.startsWith("cs.{") && Array.isArray(row[key])) return row[key].includes(value.slice(4, -1));
      return true;
    });
    const rows = tables[table];
    let selected = rows.filter(predicate);
    switch (request.method()) {
      case "PATCH":
        for (const row of selected) Object.assign(row, request.postDataJSON());
        break;
      case "POST": {
        const payload = request.postDataJSON();
        if (table === "brand_profiles") {
          selected = rows.filter((row) => row.workspace_id === payload.workspace_id);
          for (const row of selected) Object.assign(row, payload);
          break;
        }
        selected = [payload].flat().map((row) => ({
          id: "audit-example-" + ++sequence, created_at: created, updated_at: created,
          ...(table === "crm_accounts" ? { stage: "new_lead", assigned_to: null, country: "US" } : {}),
          ...(table === "crm_tasks" ? { status: "open" } : {}),
          ...(table === "projects" ? { status: "draft", is_active: true, client_visible: false } : {}),
          ...(table === "client_forms" ? { version: 1, published_at: null } : {}),
          ...(table === "document_templates" ? { version: 1, is_active: true } : {}),
          ...(table === "expense_receipts" ? { currency: "USD", shared_with_client: false, shared_at: null } : {}),
          ...row,
          ...(table === "project_milestones" ? { status: "pending", is_active: true } : {}),
          ...(table === "vision_decks" ? { status: "draft", share_enabled: false, accent_color: row.accent_color ?? "#14c8f2" } : {}),
        }));
        rows.push(...selected);
        break;
      }
      case "DELETE":
        tables[table] = rows.filter((row) => !predicate(row));
        break;
    }
    if (table === "crm_accounts")
      selected = selected.map((row) => ({ ...row, crm_contacts: tables.crm_contacts.filter((contact) => contact.account_id === row.id) }));
    return single ? selected[0] ?? null : selected;
  };
}
