import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function requireOwner(userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "dream_wave_owner")
    .maybeSingle();
  if (!data) throw new Error("owner_required");
  return supabaseAdmin;
}

export type OsPromoColor = "ocean" | "violet" | "emerald" | "sunset";
export type ComplimentaryPlan = "standard" | "full" | "expanded";

export type ComplimentaryAccessCode = {
  id: string;
  label: string;
  code_hint: string;
  plan: ComplimentaryPlan;
  max_redemptions: number;
  redemption_count: number;
  starts_at: string;
  expires_at: string | null;
  access_ends_at: string | null;
  eligible_email: string | null;
  eligible_email_domain: string | null;
  is_active: boolean;
  created_at: string;
  grants: Array<{
    id: string;
    user_id: string;
    workspace_id: string;
    plan: ComplimentaryPlan;
    status: "active" | "revoked" | "expired";
    access_ends_at: string | null;
    granted_at: string;
    revoked_at: string | null;
    revoke_reason: string | null;
    email: string;
  }>;
};

export const getOsOperationsStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: Record<string, never>) => data)
  .handler(async ({ context }) => {
    const admin = await requireOwner(context.userId);
    const staleBefore = new Date(Date.now() - 30 * 60_000).toISOString();
    const [control, lifecycle, stale] = await Promise.all([
      admin
        .from("publishing_controls" as never)
        .select("paused,reason,changed_at")
        .is("workspace_id", null)
        .maybeSingle(),
      admin.from("social_subscription_lifecycle" as never).select("state"),
      admin
        .from("publish_attempts")
        .select("id", { count: "exact", head: true })
        .eq("status", "sending")
        .lte("attempted_at", staleBefore),
    ]);
    if (control.error) throw control.error;
    if (lifecycle.error) throw lifecycle.error;
    if (stale.error) throw stale.error;
    const states = ((lifecycle.data ?? []) as Array<{ state: string }>).reduce<
      Record<string, number>
    >((result, row) => ({ ...result, [row.state]: (result[row.state] ?? 0) + 1 }), {});
    return {
      globalPause:
        (control.data as {
          paused?: boolean;
          reason?: string | null;
          changed_at?: string;
        } | null) ?? null,
      lifecycle: states,
      stalePublishingAttempts: stale.count ?? 0,
    };
  });

export const setGlobalPublishingPause = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { paused: boolean; reason?: string }) => data)
  .handler(async ({ data, context }) => {
    const admin = await requireOwner(context.userId);
    const result = await admin.from("publishing_controls" as never).upsert(
      {
        workspace_id: null,
        paused: data.paused,
        reason: data.paused
          ? data.reason?.trim() ||
            "Publishing is temporarily paused while Dream Wave checks the service."
          : null,
        changed_by: context.userId,
        changed_at: new Date().toISOString(),
      } as never,
      { onConflict: "workspace_id" },
    );
    if (result.error) throw result.error;
    await admin.from("activity_logs").insert({
      actor_user_id: context.userId,
      action: data.paused ? "global_publishing_paused" : "global_publishing_resumed",
      entity_type: "publishing_control",
      safe_metadata: { reason: data.reason?.trim() || null },
    });
    return { paused: data.paused };
  });

export const listOsPromoCodes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: Record<string, never>) => data)
  .handler(async ({ context }) => {
    const admin = await requireOwner(context.userId);
    const { data, error } = await admin
      .from("os_promo_codes" as never)
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as Array<{
      id: string;
      code: string;
      name: string;
      bonus_trial_days: number;
      max_redemptions: number;
      redemption_count: number;
      starts_at: string;
      expires_at: string | null;
      is_active: boolean;
      color_theme: OsPromoColor;
      created_at: string;
    }>;
  });

export const createOsPromoCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (data: {
      code: string;
      name: string;
      bonusTrialDays: number;
      maxRedemptions: number;
      startsAt?: string | null;
      expiresAt?: string | null;
      colorTheme: OsPromoColor;
    }) => data,
  )
  .handler(async ({ data, context }) => {
    const admin = await requireOwner(context.userId);
    const code = data.code.trim().toUpperCase();
    const name = data.name.trim();
    if (!/^[A-Z0-9][A-Z0-9-]{2,23}$/.test(code))
      throw new Error("Use 3–24 letters, numbers, or hyphens for the promo code.");
    if (!name || name.length > 80) throw new Error("Add a promo name up to 80 characters.");
    if (
      !Number.isInteger(data.bonusTrialDays) ||
      data.bonusTrialDays < 1 ||
      data.bonusTrialDays > 30
    )
      throw new Error("Promo trial duration must be between 1 and 30 days.");
    if (
      !Number.isInteger(data.maxRedemptions) ||
      data.maxRedemptions < 1 ||
      data.maxRedemptions > 100000
    )
      throw new Error("Redemption limit must be between 1 and 100,000.");
    const startsAt = data.startsAt ? new Date(data.startsAt) : new Date();
    const expiresAt = data.expiresAt ? new Date(data.expiresAt) : null;
    if (Number.isNaN(startsAt.getTime()) || (expiresAt && Number.isNaN(expiresAt.getTime())))
      throw new Error("Enter valid promo dates.");
    if (expiresAt && expiresAt <= startsAt)
      throw new Error("Expiration must be after the start date.");
    const result = await admin.from("os_promo_codes" as never).insert({
      code,
      name,
      bonus_trial_days: data.bonusTrialDays,
      max_redemptions: data.maxRedemptions,
      starts_at: startsAt.toISOString(),
      expires_at: expiresAt?.toISOString() ?? null,
      color_theme: data.colorTheme,
      created_by: context.userId,
    } as never);
    if (result.error) {
      if (result.error.message.toLowerCase().includes("unique"))
        throw new Error("That promo code already exists.");
      throw result.error;
    }
    await admin.from("activity_logs").insert({
      actor_user_id: context.userId,
      action: "os_promo_code_created",
      entity_type: "os_promo_code",
      safe_metadata: { code, trial_duration_days: data.bonusTrialDays, account_limit: 3 },
    });
    return { created: true };
  });

// Updates only the selected promo's future redemption rules. Existing redemptions,
// subscriber trial dates, and all other promo codes are intentionally untouched.
export const updateOsPromoCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (data: {
      promoId: string;
      name: string;
      bonusTrialDays: number;
      maxRedemptions: number;
      startsAt?: string;
      expiresAt?: string | null;
    }) => data,
  )
  .handler(async ({ data, context }) => {
    const admin = await requireOwner(context.userId);
    const { data: currentRaw, error: lookupError } = await admin
      .from("os_promo_codes" as never)
      .select("id,code,redemption_count,max_redemptions,bonus_trial_days,starts_at,expires_at,name")
      .eq("id", data.promoId)
      .maybeSingle();
    if (lookupError) throw lookupError;
    const current = currentRaw as {
      id: string;
      code: string;
      redemption_count: number;
      max_redemptions: number;
      bonus_trial_days: number;
      starts_at: string;
      expires_at: string | null;
      name: string;
    } | null;
    if (!current) throw new Error("Promo code not found.");
    const name = data.name.trim();
    if (!name || name.length > 80) throw new Error("Enter a name up to 80 characters.");
    if (
      !Number.isInteger(data.bonusTrialDays) ||
      data.bonusTrialDays < 1 ||
      data.bonusTrialDays > 30
    )
      throw new Error(
        "Trial duration must be between 1 and 30 days under current trial safeguards.",
      );
    if (
      !Number.isInteger(data.maxRedemptions) ||
      data.maxRedemptions < Math.max(1, current.redemption_count) ||
      data.maxRedemptions > 100000
    )
      throw new Error(
        "Redemption limit must be at least the number already used and at most 100,000.",
      );
    const startsAt = new Date(data.startsAt ?? current.starts_at);
    const expiration = data.expiresAt === undefined ? current.expires_at : data.expiresAt;
    const expiresAt = expiration === null ? null : new Date(expiration);
    if (Number.isNaN(startsAt.getTime()) || (expiresAt && Number.isNaN(expiresAt.getTime())))
      throw new Error("Enter valid promo dates.");
    if (expiresAt && expiresAt <= startsAt)
      throw new Error("Expiration must be after the start date.");
    const changes = {
      name,
      bonus_trial_days: data.bonusTrialDays,
      max_redemptions: data.maxRedemptions,
      ...(data.startsAt === undefined ? {} : { starts_at: startsAt.toISOString() }),
      ...(data.expiresAt === undefined ? {} : { expires_at: expiresAt?.toISOString() ?? null }),
    };
    const { data: updated, error } = await admin
      .from("os_promo_codes" as never)
      .update(changes as never)
      .eq("id", data.promoId)
      .eq("redemption_count", current.redemption_count)
      .eq("starts_at", current.starts_at)
      .filter("expires_at", current.expires_at === null ? "is" : "eq", current.expires_at)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!updated) throw new Error("The promo changed while editing. Refresh and try again.");
    await admin.from("activity_logs").insert({
      actor_user_id: context.userId,
      action: "os_promo_code_edited",
      entity_type: "os_promo_code",
      entity_id: data.promoId,
      safe_metadata: {
        code: current.code,
        before: {
          name: current.name,
          bonus_trial_days: current.bonus_trial_days,
          max_redemptions: current.max_redemptions,
          starts_at: current.starts_at,
          expires_at: current.expires_at,
        },
        after: { starts_at: current.starts_at, expires_at: current.expires_at, ...changes },
      },
    });
    return { updated: true };
  });

export const setOsPromoCodeActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { promoId: string; active: boolean }) => data)
  .handler(async ({ data, context }) => {
    const admin = await requireOwner(context.userId);
    const result = await admin
      .from("os_promo_codes" as never)
      .update({ is_active: data.active } as never)
      .eq("id", data.promoId);
    if (result.error) throw result.error;
    await admin.from("activity_logs").insert({
      actor_user_id: context.userId,
      action: "os_promo_code_status_changed",
      entity_type: "os_promo_code",
      entity_id: data.promoId,
      safe_metadata: { active: data.active },
    });
    return { updated: true };
  });

export const deleteOsPromoCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { promoId: string }) => data)
  .handler(async ({ data, context }) => {
    const admin = await requireOwner(context.userId);
    const { data: rawPromo, error: lookupError } = await admin
      .from("os_promo_codes" as never)
      .select("id,code,name,redemption_count")
      .eq("id", data.promoId)
      .maybeSingle();
    if (lookupError) throw lookupError;
    const promo = rawPromo as {
      id: string;
      code: string;
      name: string;
      redemption_count: number;
    } | null;
    if (!promo) throw new Error("Promo code not found.");
    if (promo.redemption_count > 0) {
      throw new Error("Redeemed promo codes cannot be deleted. Pause the code instead.");
    }
    const result = await admin
      .from("os_promo_codes" as never)
      .delete()
      .eq("id", data.promoId)
      .eq("redemption_count", 0)
      .select("id")
      .maybeSingle();
    if (result.error) {
      if (result.error.code === "23503") {
        throw new Error("Redeemed promo codes cannot be deleted. Pause the code instead.");
      }
      throw result.error;
    }
    if (!result.data) throw new Error("Promo code was redeemed before it could be deleted.");
    await admin.from("activity_logs").insert({
      actor_user_id: context.userId,
      action: "os_promo_code_deleted",
      entity_type: "os_promo_code",
      entity_id: data.promoId,
      safe_metadata: { code: promo.code, name: promo.name },
    });
    return { deleted: true };
  });

export const listComplimentaryAccessCodes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: Record<string, never>) => data)
  .handler(async ({ context }) => {
    const admin = await requireOwner(context.userId);
    const [codesResult, grantsResult] = await Promise.all([
      admin
        .from("waveos_complimentary_codes" as never)
        .select(
          "id,label,code_hint,plan,max_redemptions,redemption_count,starts_at,expires_at,access_ends_at,eligible_email,eligible_email_domain,is_active,created_at",
        )
        .order("created_at", { ascending: false }),
      admin
        .from("waveos_complimentary_grants" as never)
        .select(
          "id,code_id,user_id,workspace_id,plan,status,access_ends_at,granted_at,revoked_at,revoke_reason",
        )
        .order("granted_at", { ascending: false }),
    ]);
    if (codesResult.error) throw codesResult.error;
    if (grantsResult.error) throw grantsResult.error;
    const grants = (grantsResult.data ?? []) as Array<{
      id: string;
      code_id: string;
      user_id: string;
      workspace_id: string;
      plan: ComplimentaryPlan;
      status: "active" | "revoked" | "expired";
      access_ends_at: string | null;
      granted_at: string;
      revoked_at: string | null;
      revoke_reason: string | null;
    }>;
    const emails = new Map<string, string>();
    await Promise.all(
      [...new Set(grants.map((grant) => grant.user_id))].map(async (userId) => {
        const result = await admin.auth.admin.getUserById(userId);
        emails.set(userId, result.data.user?.email ?? "Unknown user");
      }),
    );
    return ((codesResult.data ?? []) as Omit<ComplimentaryAccessCode, "grants">[]).map((code) => ({
      ...code,
      grants: grants
        .filter((grant) => grant.code_id === code.id)
        .map(({ code_id: _codeId, ...grant }) => ({
          ...grant,
          email: emails.get(grant.user_id) ?? "Unknown user",
        })),
    }));
  });

export const createComplimentaryAccessCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (data: {
      label: string;
      plan: ComplimentaryPlan;
      maxRedemptions: number;
      startsAt?: string | null;
      expiresAt?: string | null;
      accessEndsAt?: string | null;
      eligibleEmail?: string | null;
      eligibleEmailDomain?: string | null;
    }) => data,
  )
  .handler(async ({ data, context }) => {
    const admin = await requireOwner(context.userId);
    const label = data.label.trim();
    if (!label || label.length > 80) throw new Error("Add a label up to 80 characters.");
    if (!(["standard", "full", "expanded"] as const).includes(data.plan))
      throw new Error("Choose a valid WaveOS tier.");
    if (
      !Number.isInteger(data.maxRedemptions) ||
      data.maxRedemptions < 1 ||
      data.maxRedemptions > 100000
    )
      throw new Error("Redemption limit must be between 1 and 100,000.");
    const startsAt = data.startsAt ? new Date(data.startsAt) : new Date();
    const expiresAt = data.expiresAt ? new Date(data.expiresAt) : null;
    const accessEndsAt = data.accessEndsAt ? new Date(data.accessEndsAt) : null;
    if (
      Number.isNaN(startsAt.getTime()) ||
      (expiresAt && Number.isNaN(expiresAt.getTime())) ||
      (accessEndsAt && Number.isNaN(accessEndsAt.getTime()))
    )
      throw new Error("Enter valid access dates.");
    if (expiresAt && expiresAt <= startsAt)
      throw new Error("Code expiration must be after its start date.");
    if (accessEndsAt && accessEndsAt <= startsAt)
      throw new Error("Access end must be after the code start date.");
    const eligibleEmail = data.eligibleEmail?.trim().toLowerCase() || null;
    if (eligibleEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(eligibleEmail))
      throw new Error("Enter a valid eligible email address.");
    const eligibleEmailDomain =
      data.eligibleEmailDomain?.trim().toLowerCase().replace(/^@/, "") || null;
    if (eligibleEmailDomain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(eligibleEmailDomain))
      throw new Error("Enter a valid eligible email domain.");
    if (eligibleEmail && eligibleEmailDomain)
      throw new Error("Limit by either one email or one domain, not both.");

    const { createHash, randomBytes } = await import("node:crypto");
    const rawCode = `WAVE-${randomBytes(18).toString("base64url").toUpperCase()}`;
    const codeHash = createHash("sha256").update(rawCode).digest("hex");
    const result = await admin.from("waveos_complimentary_codes" as never).insert({
      label,
      code_hash: codeHash,
      code_hint: rawCode.slice(-8),
      plan: data.plan,
      max_redemptions: data.maxRedemptions,
      starts_at: startsAt.toISOString(),
      expires_at: expiresAt?.toISOString() ?? null,
      access_ends_at: accessEndsAt?.toISOString() ?? null,
      eligible_email: eligibleEmail,
      eligible_email_domain: eligibleEmailDomain,
      created_by: context.userId,
    } as never);
    if (result.error) throw result.error;
    await admin.from("activity_logs").insert({
      actor_user_id: context.userId,
      action: "complimentary_access_code_created",
      entity_type: "waveos_complimentary_code",
      safe_metadata: {
        label,
        plan: data.plan,
        max_redemptions: data.maxRedemptions,
        expires_at: expiresAt?.toISOString() ?? null,
        access_ends_at: accessEndsAt?.toISOString() ?? null,
        eligible_email: eligibleEmail,
        eligible_email_domain: eligibleEmailDomain,
      },
    });
    return { code: rawCode };
  });

export const setComplimentaryAccessCodeActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { codeId: string; active: boolean }) => data)
  .handler(async ({ data, context }) => {
    const admin = await requireOwner(context.userId);
    const result = await admin
      .from("waveos_complimentary_codes" as never)
      .update({ is_active: data.active, updated_at: new Date().toISOString() } as never)
      .eq("id", data.codeId);
    if (result.error) throw result.error;
    await admin.from("activity_logs").insert({
      actor_user_id: context.userId,
      action: data.active
        ? "complimentary_access_code_resumed"
        : "complimentary_access_code_paused",
      entity_type: "waveos_complimentary_code",
      entity_id: data.codeId,
    });
    return { updated: true };
  });

export const revokeComplimentaryAccessGrant = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { grantId: string; reason?: string }) => data)
  .handler(async ({ data, context }) => {
    const admin = await requireOwner(context.userId);
    const result = await (
      admin.rpc as unknown as (
        name: string,
        args: Record<string, unknown>,
      ) => Promise<{ data: boolean | null; error: Error | null }>
    )("revoke_waveos_complimentary_grant", {
      _grant_id: data.grantId,
      _actor_user_id: context.userId,
      _reason: data.reason?.trim() || null,
    });
    if (result.error) throw result.error;
    if (!result.data) throw new Error("That complimentary grant is no longer active.");
    return { revoked: true };
  });

export const listOsAccounts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { search?: string; page?: number; pageSize?: number }) => data)
  .handler(async ({ data, context }) => {
    const admin = await requireOwner(context.userId);
    const page = Math.max(1, data.page ?? 1);
    // The UI uses 30 rows. Owner-only CSV exports may request larger pages so
    // the browser does not repeat the full Auth/profile lookup for every page.
    const pageSize = Math.min(1000, Math.max(10, data.pageSize ?? 30));
    const { data: rawProfiles, error } = await admin
      .from("profiles" as never)
      .select("id,first_name,last_name,created_at,payments_enabled")
      .eq("account_source", "os_data")
      .order("created_at", { ascending: false });
    if (error) throw error;
    const profiles = (rawProfiles ?? []) as Array<{
      id: string;
      first_name: string | null;
      last_name: string | null;
      created_at: string;
      payments_enabled: boolean;
    }>;
    const userIds = profiles.map((profile) => profile.id);
    const { data: memberships } = userIds.length
      ? await admin.from("workspace_members").select("user_id,workspace_id").in("user_id", userIds)
      : { data: [] as Array<{ user_id: string; workspace_id: string }> };
    const workspaceByUser = new Map(
      (memberships ?? []).map((row) => [row.user_id, row.workspace_id]),
    );
    const workspaceIds = [...new Set(workspaceByUser.values())];
    const { data: rawSubscriptions } = workspaceIds.length
      ? await admin
          .from("workspace_social_subscriptions" as never)
          .select(
            "workspace_id,plan,status,internal_test_access,billing_interval,account_limit,trial_started_at,trial_ends_at,current_period_end,cancel_at_period_end",
          )
          .in("workspace_id", workspaceIds)
      : { data: [] };
    const subscriptions = (rawSubscriptions ?? []) as Array<{
      workspace_id: string;
      plan: string;
      status: string;
      internal_test_access: boolean;
      billing_interval: string | null;
      account_limit: number;
      trial_started_at: string | null;
      trial_ends_at: string | null;
      current_period_end: string | null;
      cancel_at_period_end: boolean;
    }>;
    const subscriptionByWorkspace = new Map(subscriptions.map((row) => [row.workspace_id, row]));
    const { data: rawRedemptions } = workspaceIds.length
      ? await admin
          .from("os_promo_redemptions" as never)
          .select("workspace_id,promo_code_id,bonus_trial_days")
          .in("workspace_id", workspaceIds)
      : { data: [] };
    const redemptions = (rawRedemptions ?? []) as Array<{
      workspace_id: string;
      promo_code_id: string;
      bonus_trial_days: number;
    }>;
    const promoIds = [...new Set(redemptions.map((row) => row.promo_code_id))];
    const { data: rawPromos } = promoIds.length
      ? await admin
          .from("os_promo_codes" as never)
          .select("id,code,name")
          .in("id", promoIds)
      : { data: [] };
    const promoById = new Map(
      ((rawPromos ?? []) as Array<{ id: string; code: string; name: string }>).map((row) => [
        row.id,
        row,
      ]),
    );
    const redemptionByWorkspace = new Map(redemptions.map((row) => [row.workspace_id, row]));
    const { data: connectionRows } = workspaceIds.length
      ? await admin
          .from("social_connections")
          .select("workspace_id")
          .in("workspace_id", workspaceIds)
          .eq("connected", true)
      : { data: [] as Array<{ workspace_id: string }> };
    const connectionCount = new Map<string, number>();
    for (const row of connectionRows ?? []) {
      connectionCount.set(row.workspace_id, (connectionCount.get(row.workspace_id) ?? 0) + 1);
    }
    const users = await Promise.all(
      (profiles ?? []).map(async (profile) => ({
        profile,
        user: (await admin.auth.admin.getUserById(profile.id)).data.user,
      })),
    );
    const search = data.search?.trim().toLowerCase() ?? "";
    const filtered = users.filter(
      ({ profile, user }) =>
        !search ||
        [user?.email, profile.first_name, profile.last_name].some((value) =>
          value?.toLowerCase().includes(search),
        ),
    );
    const start = (page - 1) * pageSize;
    return {
      accounts: filtered.slice(start, start + pageSize).map(({ profile, user }) => {
        const workspaceId = workspaceByUser.get(profile.id);
        const subscription = workspaceId ? subscriptionByWorkspace.get(workspaceId) : undefined;
        const connectedAccounts = workspaceId ? (connectionCount.get(workspaceId) ?? 0) : 0;
        const redemption = workspaceId ? redemptionByWorkspace.get(workspaceId) : undefined;
        const promo = redemption ? promoById.get(redemption.promo_code_id) : undefined;
        return {
          id: profile.id,
          workspaceId: workspaceId ?? null,
          email: user?.email ?? "",
          firstName: profile.first_name,
          lastName: profile.last_name,
          createdAt: profile.created_at,
          paymentsEnabled: profile.payments_enabled,
          lastSignInAt: user?.last_sign_in_at ?? null,
          plan: subscription?.plan ?? null,
          planStatus: subscription?.status ?? null,
          internalTestAccess: subscription?.internal_test_access ?? false,
          billingInterval: subscription?.billing_interval ?? null,
          accountLimit: subscription?.account_limit ?? 0,
          trialStartedAt: subscription?.trial_started_at ?? null,
          trialEndsAt: subscription?.trial_ends_at ?? null,
          currentPeriodEnd: subscription?.current_period_end ?? null,
          cancelAtPeriodEnd: subscription?.cancel_at_period_end ?? false,
          connectedAccounts,
          remainingAccounts: Math.max(0, (subscription?.account_limit ?? 0) - connectedAccounts),
          promoCode: promo?.code ?? null,
          promoName: promo?.name ?? null,
          promoBonusTrialDays: redemption?.bonus_trial_days ?? 0,
        };
      }),
      total: filtered.length,
      page,
      pageSize,
    };
  });

export const updateOsAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { userId: string; firstName: string; lastName: string; email: string }) => data)
  .handler(async ({ data, context }) => {
    const admin = await requireOwner(context.userId);
    const { data: rawProfile } = await admin
      .from("profiles" as never)
      .select("account_source")
      .eq("id", data.userId)
      .maybeSingle();
    const profile = rawProfile as { account_source?: string } | null;
    if (profile?.account_source !== "os_data") throw new Error("os_account_not_found");
    const email = data.email.trim().toLowerCase();
    const auth = await admin.auth.admin.updateUserById(data.userId, {
      email,
      user_metadata: {
        first_name: data.firstName.trim(),
        last_name: data.lastName.trim(),
        account_source: "os_data",
      },
    });
    if (auth.error) throw auth.error;
    const updated = await admin
      .from("profiles" as never)
      .update({
        first_name: data.firstName.trim() || null,
        last_name: data.lastName.trim() || null,
      } as never)
      .eq("id", data.userId);
    if (updated.error) throw updated.error;
    await admin.from("activity_logs").insert({
      actor_user_id: context.userId,
      action: "os_account_updated",
      entity_type: "profile",
      entity_id: data.userId,
      safe_metadata: { email },
    });
    return { updated: true };
  });

export const sendOsAccountPasswordReset = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { userId: string }) => data)
  .handler(async ({ data, context }) => {
    const admin = await requireOwner(context.userId);
    const [{ data: rawProfile }, userResult] = await Promise.all([
      admin
        .from("profiles" as never)
        .select("account_source")
        .eq("id", data.userId)
        .maybeSingle(),
      admin.auth.admin.getUserById(data.userId),
    ]);
    const profile = rawProfile as { account_source?: string } | null;
    if (profile?.account_source !== "os_data" || !userResult.data.user?.email)
      throw new Error("os_account_not_found");
    const origin = process.env.WAVEOS_APP_URL ?? "https://waveos.dreamwavemedia.co";
    const result = await admin.auth.resetPasswordForEmail(userResult.data.user.email, {
      redirectTo: new URL("/reset-password", origin).toString(),
    });
    if (result.error) throw result.error;
    await admin.from("activity_logs").insert({
      actor_user_id: context.userId,
      action: "os_account_password_reset_sent",
      entity_type: "profile",
      entity_id: data.userId,
      safe_metadata: { email: userResult.data.user.email },
    });
    return { sent: true };
  });

export const setOsAccountPayments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { userId: string; enabled: boolean }) => data)
  .handler(async ({ data, context }) => {
    await requireOwner(context.userId);
    const result = await context.supabase.rpc(
      "admin_set_os_account_payments" as never,
      { _user_id: data.userId, _enabled: data.enabled } as never,
    );
    if (result.error) throw result.error;
    return { updated: true };
  });

export const deleteOsAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { userId: string; confirmEmail: string }) => data)
  .handler(async ({ data, context }) => {
    const admin = await requireOwner(context.userId);
    const [{ data: rawProfile }, userResult] = await Promise.all([
      admin
        .from("profiles" as never)
        .select("account_source")
        .eq("id", data.userId)
        .maybeSingle(),
      admin.auth.admin.getUserById(data.userId),
    ]);
    const profile = rawProfile as { account_source?: string } | null;
    const email = userResult.data.user?.email?.toLowerCase();
    if (profile?.account_source !== "os_data" || !email) throw new Error("os_account_not_found");
    if (data.confirmEmail.trim().toLowerCase() !== email)
      throw new Error("confirmation_email_mismatch");
    await admin.from("activity_logs").insert({
      actor_user_id: context.userId,
      action: "os_account_deleted",
      entity_type: "profile",
      entity_id: data.userId,
      safe_metadata: { email },
    });
    const result = await admin.auth.admin.deleteUser(data.userId);
    if (result.error) throw result.error;
    return { deleted: true };
  });
