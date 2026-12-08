import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import {
  Home,
  Heart,
  Images,
  Calendar,
  BarChart3,
  Share2,
  Sparkles,
  PenSquare,
  MessageSquare,
  Settings,
  Users2,
  ShieldCheck,
  CheckSquare,
  ChevronsUpDown,
  LogOut,
  Menu,
  Plus,
  Upload,
  Wand2,
  X,
  FileText,
  User,
  BriefcaseBusiness,
  Mail,
  Camera,
  FileStack,
  QrCode,
  FolderKanban,
  Tag,
  Database,
  Megaphone,
  Palette,
  Radar,
  Flame,
  Lock,
  ChevronDown,
} from "lucide-react";
import { toast } from "sonner";
import { canViewClientFinancials } from "@/lib/client-account-access";
import { clearAuthenticatedBrowserState } from "@/lib/auth-session-state";
import { isWorkspaceNavigationAllowed } from "@/lib/staff-route-access";
import { WorkspaceTour } from "./workspace-tour";
import { NotificationsBell } from "./notifications-bell";

import { cn } from "@/lib/utils";
import { accountDisplayName, visibleAccountEmail } from "@/lib/identity-display";
import { supabase } from "@/integrations/supabase/client";
import { WaveLogo } from "@/components/branding/wave-logo";
import { useCurrentUser } from "@/hooks/use-waveos";
import { useImpersonateClient } from "@/hooks/use-impersonation";
import { useClientProjects } from "@/hooks/use-client-projects";

import { WorkspaceProvider, useWorkspace } from "./workspace-context";
import { ImpersonationBanner } from "./impersonation-banner";
import { AccountStatusBanner } from "./account-status-banner";
import { ProductionHealthBanner } from "./production-health-banner";

import type { FeatureKey } from "@/lib/permissions";
import { publicSubscriptionActive, usePermissions } from "@/hooks/use-permissions";
import { useWorkspaceBranding, workspaceThemeStyle } from "@/hooks/use-workspace-branding";
import { WorkspaceBrandmark } from "@/components/branding/workspace-brandmark";

interface NavItem {
  to: string;
  hash?: string;
  label: string;
  icon: typeof Home;
  staffOnly?: boolean;
  ownerOnly?: boolean;
  mediaOnly?: boolean;
  // When set, the nav item is only shown if the active workspace can access
  // this feature. Undefined = universal (always shown to any workspace member).
  feature?: FeatureKey;
}

const CLIENT_FINANCIAL_SECTIONS = new Set(["invoices", "contracts", "wedding-contracts", "wedding-invoices"]);
const HOME_NAV_SECTIONS = new Set(["invoices", "wedding-contracts", "wedding-invoices", "wedding-contact"]);

function isCurrentNavItem(item: NavItem, { pathname, hash }: { pathname: string; hash: string }) {
  if (item.hash) return pathname === item.to && hash === item.hash;
  if (item.to === "/home" && HOME_NAV_SECTIONS.has(hash)) return false;
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

const CLIENT_NAV: NavItem[] = [
  {
    to: "/trending-now",
    label: "Trending Now",
    icon: Flame,
    feature: "can_use_competitive_intelligence",
  },
  { to: "/home", label: "Overview", icon: Home },
  { to: "/my-agent", label: "My Agent", icon: Sparkles, feature: "can_use_ai_tools" },
  { to: "/deliveries", label: "Deliveries", icon: Images },
  { to: "/home", hash: "invoices", label: "Invoices & Payments", icon: FileText },
  { to: "/social", label: "Social Media", icon: Share2, feature: "can_connect_socials" },
  {
    to: "/analytics",
    label: "Analytics",
    icon: BarChart3,
    feature: "can_view_analytics_checkup",
  },
  {
    to: "/creative-studio",
    label: "Creative Studio",
    icon: Palette,
    feature: "can_use_creative_studio",
  },
  {
    to: "/campaigns",
    label: "Campaign Manager",
    icon: Megaphone,
    feature: "can_use_campaign_manager",
  },
  {
    to: "/competitive-intelligence",
    label: "Competitive Intel",
    icon: Radar,
    feature: "can_use_competitive_intelligence",
  },
  { to: "/content", label: "Media Library", icon: Images, feature: "can_view_media_library" },
  { to: "/calendar", label: "Calendar", icon: Calendar, feature: "can_view_calendar_preview" },
  { to: "/brand-voice", label: "Brand Voice", icon: Sparkles, feature: "can_manage_brand_voice" },
  { to: "/approvals", label: "Approvals", icon: CheckSquare },
  {
    to: "/feedback",
    label: "Request Something",
    icon: MessageSquare,
    feature: "can_contact_support",
  },
  { to: "/settings", label: "Settings", icon: Settings },
];

const PUBLIC_OS_NAV: NavItem[] = [
  {
    to: "/trending-now",
    label: "Trending Now",
    icon: Flame,
    feature: "can_use_competitive_intelligence",
  },
  { to: "/home", label: "Overview", icon: Home },
  { to: "/my-agent", label: "My Agent", icon: Sparkles, feature: "can_use_ai_tools" },
  { to: "/create", label: "Create Post", icon: PenSquare, feature: "can_create_content" },
  { to: "/social", label: "Social Media", icon: Share2, feature: "can_connect_socials" },
  {
    to: "/analytics",
    label: "Analytics",
    icon: BarChart3,
    feature: "can_view_analytics_checkup",
  },
  {
    to: "/creative-studio",
    label: "Creative Studio",
    icon: Palette,
    feature: "can_use_creative_studio",
  },
  {
    to: "/campaigns",
    label: "Campaign Manager",
    icon: Megaphone,
    feature: "can_use_campaign_manager",
  },
  {
    to: "/competitive-intelligence",
    label: "Competitive Intel",
    icon: Radar,
    feature: "can_use_competitive_intelligence",
  },
  { to: "/content", label: "Media Library", icon: Images, feature: "can_view_media_library" },
  { to: "/calendar", label: "Calendar", icon: Calendar, feature: "can_view_calendar_preview" },
  { to: "/brand-voice", label: "Brand Voice", icon: Sparkles, feature: "can_manage_brand_voice" },
  { to: "/settings", label: "Settings", icon: Settings },
];

// Keep Outlook features out of navigation until their Lovable Cloud Edge
// Functions are deployed. Flip this to true when that backend is ready.
const OUTLOOK_INTEGRATIONS_ENABLED = false;

const STAFF_NAV: NavItem[] = [
  { to: "/videographer", label: "Production", icon: Camera, staffOnly: true, mediaOnly: true },
  { to: "/projects", label: "Projects", icon: FolderKanban, staffOnly: true },
  { to: "/crm", label: "CRM", icon: BriefcaseBusiness, staffOnly: true },
  ...(OUTLOOK_INTEGRATIONS_ENABLED
    ? [
        { to: "/outlook", label: "Outlook Calendar", icon: Calendar, staffOnly: true },
        { to: "/staff-email", label: "Staff Email", icon: Mail, staffOnly: true },
      ]
    : []),
  { to: "/clients", label: "Clients", icon: Users2, staffOnly: true, ownerOnly: true },
  { to: "/os-data", label: "OS Data", icon: Database, staffOnly: true, ownerOnly: true },
  {
    to: "/saas-dashboard",
    label: "SaaS Dashboard",
    icon: BarChart3,
    staffOnly: true,
    ownerOnly: true,
  },
  { to: "/approvals", label: "Approvals", icon: CheckSquare, staffOnly: true },
  { to: "/vision-studio", label: "Vision Studio", icon: Sparkles, staffOnly: true },
  { to: "/templates", label: "DOCUMENTS", icon: FileStack, staffOnly: true, ownerOnly: true },
  { to: "/catalog", label: "Services & Pricing", icon: Tag, staffOnly: true },
  { to: "/payments", label: "Payments", icon: BarChart3, staffOnly: true, ownerOnly: true },
  { to: "/tools", label: "Tools", icon: QrCode, staffOnly: true, ownerOnly: true },
  { to: "/admin", label: "Staff", icon: ShieldCheck, staffOnly: true, ownerOnly: true },
];

const TEAM_NAV: NavItem[] = [
  { to: "/home", label: "Overview", icon: Home },
  { to: "/my-agent", label: "My Agent", icon: Sparkles, feature: "can_use_ai_tools" },
  { to: "/crm", label: "CRM", icon: BriefcaseBusiness, staffOnly: true },
  { to: "/approvals", label: "Approvals", icon: CheckSquare, staffOnly: true },
  { to: "/vision-studio", label: "Vision Studio", icon: Sparkles, staffOnly: true },
];

const ADMIN_SECTION_PATHS = ["/projects", "/crm", "/vision-studio", "/templates", "/payments"];
const ADMIN_SECTION_LABELS: Record<string, string> = { "/projects": "My Projects", "/templates": "Documents" };

const MEDIA_MANAGER_CLIENT_NAV = CLIENT_NAV.filter(
  (item) => item.hash !== "invoices" && item.to !== "/feedback" && item.to !== "/settings",
);

const MOBILE_NAV: NavItem[] = [
  { to: "/home", label: "Overview", icon: Home },
  { to: "/deliveries", label: "Deliveries", icon: Images },
  { to: "/home", hash: "invoices", label: "Invoices", icon: FileText },
  { to: "/social", label: "Social", icon: Share2, feature: "can_connect_socials" },
  { to: "/calendar", label: "Calendar", icon: Calendar, feature: "can_view_calendar_preview" },
  { to: "/content", label: "Library", icon: Images, feature: "can_view_media_library" },
  { to: "/settings", label: "More", icon: Settings },
];

const PUBLIC_OS_MOBILE_NAV: NavItem[] = [
  { to: "/home", label: "Overview", icon: Home },
  { to: "/create", label: "Create", icon: PenSquare, feature: "can_create_content" },
  { to: "/social", label: "Social", icon: Share2, feature: "can_connect_socials" },
  { to: "/calendar", label: "Calendar", icon: Calendar, feature: "can_view_calendar_preview" },
  { to: "/settings", label: "More", icon: Settings },
];

const PUBLIC_OS_UPSELL_FEATURES = new Set<FeatureKey>([
  "can_use_creative_studio",
  "can_use_campaign_manager",
  "can_use_competitive_intelligence",
]);

// Layer 1 (project_client) client-facing nav. All entries reuse existing
// routes — no new routes are created. "Your Content" and "Invoices & Payments"
// scroll to the corresponding section of the Overview.
const LAYER1_NAV: NavItem[] = [
  { to: "/home", label: "Overview", icon: Home },
  {
    to: "/analytics",
    label: "Analytics",
    icon: BarChart3,
    feature: "can_view_analytics_checkup",
  },
  { to: "/approvals", label: "Approvals", icon: CheckSquare },
  { to: "/deliveries", label: "Deliveries", icon: Images },
  { to: "/home", hash: "invoices", label: "Invoices & Payments", icon: FileText },
  { to: "/settings", label: "Your Information", icon: User },
  { to: "/feedback", label: "Request Something", icon: MessageSquare },
];

const LAYER1_MOBILE_NAV: NavItem[] = [
  { to: "/home", label: "Home", icon: Home },
  {
    to: "/analytics",
    label: "Analytics",
    icon: BarChart3,
    feature: "can_view_analytics_checkup",
  },
  { to: "/deliveries", label: "Deliveries", icon: Images },
  { to: "/approvals", label: "Approvals", icon: CheckSquare },
  { to: "/home", hash: "invoices", label: "Invoices", icon: FileText },
  { to: "/settings", label: "More", icon: Menu },
];

const WEDDING_ALLOWED_PATHS = ["/home", "/wedding-content", "/analytics", "/updates", "/settings"];

const WEDDING_NAV: NavItem[] = [
  { to: "/home", label: "Wedding Overview", icon: Heart },
  { to: "/wedding-content", label: "Deliveries", icon: Images },
  {
    to: "/analytics",
    label: "Analytics",
    icon: BarChart3,
    feature: "can_view_analytics_checkup",
  },
  { to: "/home", hash: "wedding-contracts", label: "Contracts", icon: FileText },
  { to: "/home", hash: "wedding-invoices", label: "Payments", icon: FileText },
  { to: "/settings", label: "Records & Settings", icon: Settings },
  { to: "/home", hash: "wedding-contact", label: "Contact Dream Wave", icon: MessageSquare },
];

const WEDDING_MOBILE_NAV: NavItem[] = [
  { to: "/home", label: "Overview", icon: Heart },
  {
    to: "/analytics",
    label: "Analytics",
    icon: BarChart3,
    feature: "can_view_analytics_checkup",
  },
  { to: "/wedding-content", label: "Deliveries", icon: Images },
  { to: "/home", hash: "wedding-contracts", label: "Contracts", icon: FileText },
  { to: "/home", hash: "wedding-invoices", label: "Payments", icon: FileText },
  { to: "/settings", label: "More", icon: Menu },
];

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <WorkspaceProvider>
      <Shell>{children}</Shell>
    </WorkspaceProvider>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const {
    can,
    visibility,
    isLoading: permsLoading,
    access,
    isStaff,
    subscription,
  } = usePermissions();
  const { data: user, error: userError, refetch: retryUser } = useCurrentUser();
  const { activeWorkspace, error: workspaceError, retry: retryWorkspace } = useWorkspace();
  const branding = useWorkspaceBranding(activeWorkspace?.id);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [createSheetOpen, setCreateSheetOpen] = useState(false);
  useEffect(() => {
    const open = () => setMobileOpen(true);
    window.addEventListener("waveos:open-menu", open);
    return () => window.removeEventListener("waveos:open-menu", open);
  }, []);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const useWideCanvas = pathname === "/payments";
  const navigate = useNavigate();
  const isOwner = Boolean(user?.isDreamWaveOwner && isStaff);
  const isTeamMember = isStaff && !isOwner;
  const isMediaManager = isTeamMember && user?.staffType === "media_manager";
  const isCrew = isTeamMember && user?.staffType === "crew";
  const isSales = isTeamMember && !isMediaManager && !isCrew;
  const allowsRoute = (to: string) => isWorkspaceNavigationAllowed(user, to);
  const canViewFinancials = isStaff || canViewClientFinancials(activeWorkspace?.role);
  const allowsNavSection = ({ to, hash }: NavItem) =>
    canViewFinancials || to !== "/home" || !hash || !CLIENT_FINANCIAL_SECTIONS.has(hash);

  const filterByFeature = (items: NavItem[]) =>
    items.filter((i) => {
      if (!allowsRoute(i.to)) return false;
      if (i.ownerOnly) return isOwner;
      if (i.mediaOnly) return isOwner || isCrew;
      if (i.staffOnly) return isStaff;
      if (!i.feature) return true;
      if (permsLoading) return false;
      if (!isStaff && isPublicOs && PUBLIC_OS_UPSELL_FEATURES.has(i.feature)) return true;
      return isStaff ? can(i.feature) : visibility(i.feature) !== "hidden";
    });

  // Layer 1 (project_client) gets a simplified client-facing nav using
  // existing routes only. Staff always keep the full nav.
  const isLayer1 = !isStaff && access?.tier === "project_client";
  const isWeddingClient = !isStaff && access?.tier === "wedding_client";
  const isPublicOs = !isStaff && activeWorkspace?.data_source === "os_data";
  const publicPaymentRequired =
    isPublicOs && !permsLoading && !publicSubscriptionActive(subscription);
  const billingNav: NavItem[] = [{ to: "/settings", label: "Billing", icon: Settings }];

  useEffect(() => {
    if (isWeddingClient && !WEDDING_ALLOWED_PATHS.includes(pathname)) {
      void navigate({ to: "/home", replace: true });
    }
  }, [isWeddingClient, navigate, pathname]);

  useEffect(() => {
    if (publicPaymentRequired && pathname !== "/settings") {
      void navigate({ to: "/settings", replace: true });
    }
  }, [navigate, pathname, publicPaymentRequired]);

  const baseClientNav = publicPaymentRequired
    ? billingNav
    : isCrew
    ? CLIENT_NAV.filter(
        (item) => ["/my-agent", "/deliveries", "/content", "/calendar"].includes(item.to) && !item.hash,
      )
    : isSales
      ? filterByFeature(TEAM_NAV.slice(0, 2))
      : isMediaManager
        ? filterByFeature(MEDIA_MANAGER_CLIENT_NAV)
        : isPublicOs
          ? filterByFeature(PUBLIC_OS_NAV)
          : isWeddingClient
            ? access?.status === "active"
              ? WEDDING_NAV
              : WEDDING_NAV.filter((item) => item.to !== "/wedding-content")
            : isLayer1
              ? LAYER1_NAV
              : filterByFeature(CLIENT_NAV);

  // "Your Projects" only appears once staff have published a project to this
  // client account. RLS still enforces the same rule on the page itself.
  const clientProjects = useClientProjects(
    activeWorkspace?.id,
    !isStaff && !isWeddingClient && !isPublicOs && !!activeWorkspace?.id,
  );
  const hasClientProjects = (clientProjects.data?.projects.length ?? 0) > 0;
  const clientNav = (
    hasClientProjects && !isStaff && !isWeddingClient
      ? [
          baseClientNav[0],
          { to: "/my-projects", label: "Your Projects", icon: FolderKanban } as NavItem,
          ...baseClientNav.slice(1),
        ].filter(Boolean)
      : baseClientNav
  ).filter(allowsNavSection);

  const staffNav = isStaff
    ? isCrew
      ? filterByFeature(STAFF_NAV.filter((item) => item.to === "/videographer" || item.to === "/projects"))
      : filterByFeature(STAFF_NAV)
    : [];
  const distinctStaffNav = staffNav.filter((item) =>
    !clientNav.some((clientItem) => clientItem.to === item.to && clientItem.hash === item.hash),
  );
  const adminSection = isOwner
    ? ADMIN_SECTION_PATHS.flatMap((path) => staffNav.filter((item) => item.to === path)
        .map((item) => ({ ...item, label: ADMIN_SECTION_LABELS[path] ?? item.label })))
    : [];
  const inAdminSection = adminSection.some((item) => item.to === pathname);
  const mobileNav = publicPaymentRequired
    ? billingNav
    : isCrew
    ? filterByFeature([
        { to: "/my-agent", label: "My Agent", icon: Sparkles, feature: "can_use_ai_tools" },
        ...STAFF_NAV.filter((item) => item.to === "/videographer" || item.to === "/projects"),
      ])
    : isSales
      ? TEAM_NAV
      : isMediaManager
        ? filterByFeature(MEDIA_MANAGER_CLIENT_NAV).slice(0, 5)
        : isPublicOs
          ? filterByFeature(PUBLIC_OS_MOBILE_NAV)
          : isWeddingClient
            ? access?.status === "active"
              ? WEDDING_MOBILE_NAV
              : WEDDING_MOBILE_NAV.filter((item) => item.to !== "/wedding-content")
            : isLayer1
              ? LAYER1_MOBILE_NAV
              : filterByFeature(MOBILE_NAV);
  const mobilePrimaryNav = mobileNav.filter((item) => item.label !== "More" && allowsRoute(item.to) && allowsNavSection(item)).slice(0, 4);
  const showCreateFab =
    !publicPaymentRequired &&
    !isWeddingClient &&
    !isLayer1 &&
    allowsRoute("/create") &&
    (isStaff
      ? can("can_create_content")
      : !permsLoading && visibility("can_create_content") !== "hidden");
  const barNav: NavItem[] = showCreateFab
    ? mobilePrimaryNav.filter((item) => item.to !== "/create")
    : mobilePrimaryNav;
  // Merge client + staff capabilities without duplicating shared destinations
  // such as Approvals.
  const nav = [...clientNav, ...staffNav].filter(
    (item, index, items) =>
      items.findIndex((candidate) => candidate.to === item.to && candidate.hash === item.hash) ===
      index,
  );
  // Staff get Documents and Services & Pricing in the grouped phone menu; client menus
  // stay task-focused.
  const publicPlanName =
    subscription?.plan === "standard"
      ? "Ripple"
      : subscription?.plan === "full"
        ? "Current"
        : subscription?.plan === "expanded"
          ? "Tidal"
          : subscription?.plan === "trial"
            ? "Promo trial"
            : undefined;

  const guideDestinations = (() => {
    const available = [
      ...nav.filter((item) => !item.feature || can(item.feature)),
      ...(!isStaff && !isWeddingClient && canViewFinancials
        ? [{ to: "/home", hash: "contracts", label: "Contracts" } as NavItem]
        : []),
    ];

    if (!isPublicOs) return available;

    const priority = [
      "Overview",
      "My Agent",
      "Create Post",
      "Social Media",
      "Analytics",
      "Creative Studio",
      "Media Library",
      "Campaign Manager",
      "Trending Now",
      "Calendar",
      "Brand Voice",
      "Settings",
    ];
    return priority
      .map((label) => available.find((item) => item.label === label))
      .filter((item): item is NavItem => Boolean(item))
      .slice(0, 6);
  })();

  const mobileDrawerNav = isStaff
    ? [
        ...nav,
        ...filterByFeature([
          { to: "/create", label: "Create Post", icon: PenSquare, feature: "can_create_content" },
        ]),
      ].filter(
        (item, index, items) =>
          items.findIndex(
            (candidate) => candidate.to === item.to && candidate.hash === item.hash,
          ) === index,
      )
    : nav.filter((item) => item.to !== "/templates" && item.to !== "/catalog");

  return (
    <div
      className="ocean-dashboard waveos-app-shell min-h-screen overflow-x-clip bg-background text-foreground"
      style={isWeddingClient
        ? workspaceThemeStyle(branding.data?.accentColor)
        : { "--waveos-water-flow": branding.data?.hasSavedAccent ? branding.data.accentColor : undefined } as React.CSSProperties}
      data-workspace-color-customized={isWeddingClient && branding.data?.hasSavedAccent ? "true" : "false"}
    >
      {/* Sidebar — desktop */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-cyan-200/10 bg-[#031326]/95 shadow-[16px_0_50px_rgba(0,5,18,.18)] backdrop-blur-xl lg:flex">
        <div className="px-5 py-5">
          <WaveLogo />
        </div>
        <WorkspaceSwitcher />
        <nav className="mt-2 flex-1 overflow-y-auto px-3 pb-6">
          {inAdminSection && (
            <div aria-label="Admin navigation" className="mb-6">
              <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">Admin</p>
              <NavGroup items={adminSection} />
            </div>
          )}
          <NavGroup items={clientNav} />
          {isStaff && (
            <>
              <div className="mt-6 mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                Dream Wave Media
              </div>
              <NavGroup items={distinctStaffNav.filter((item) => item.to !== "/saas-dashboard" && (!inAdminSection || !ADMIN_SECTION_PATHS.includes(item.to)))} />
              {isOwner && (
                <>
                  <div className="mt-6 mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                    WaveOS App
                  </div>
                  <NavGroup items={staffNav.filter((item) => item.to === "/saas-dashboard")} />
                </>
              )}
            </>
          )}
        </nav>
        <UserFooter />
      </aside>

      {/* Mobile top bar */}
      <header
        data-global-mobile-header
        className="mobile-classic-header sticky top-0 z-30 w-full max-w-[100dvw] border-b border-cyan-200/10 bg-[#04172b]/90 backdrop-blur-xl lg:hidden"
      >
        <div className="flex h-[var(--waveos-mobile-header-height)] min-w-0 items-center justify-between gap-2 px-3 pt-[env(safe-area-inset-top)]">
          <WaveLogo compact className="min-w-0" />
          <div className="flex shrink-0 items-center gap-1">
            <NotificationsBell />
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="relative z-10 flex h-11 w-11 shrink-0 touch-manipulation items-center justify-center rounded-xl border border-border bg-elevated text-foreground"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog">
          <div
            className="absolute inset-0 bg-background/70 backdrop-blur"
            onClick={() => setMobileOpen(false)}
          />
          <div className="mobile-classic-drawer absolute inset-y-0 left-0 flex w-[min(18rem,82vw)] flex-col border-r border-cyan-200/10 bg-[#031326]/98 px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] shadow-2xl">
            <div className="flex items-center justify-between">
              <WaveLogo />
              <button
                onClick={() => setMobileOpen(false)}
                className="inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4">
              <WorkspaceSwitcher />
            </div>
            <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
              {isStaff ? (
                <MobileAdminNav items={mobileDrawerNav} onNavigate={() => setMobileOpen(false)} />
              ) : (
                <div onClick={() => setMobileOpen(false)}>
                  <NavGroup items={mobileDrawerNav} className="mt-2" />
                </div>
              )}
            </div>
            <UserFooter onExitClientView={() => setMobileOpen(false)} />
          </div>
        </div>
      )}

      {/* Main */}
      <main className="min-h-screen lg:pl-64">
        <ImpersonationBanner />
        {isMediaManager && <ManagedClientBanner />}
        <ProductionHealthBanner enabled={isOwner} />
        <AccountStatusBanner />
        <div
          className={cn(
            "waveos-route-content mx-auto min-w-0 px-3 pb-[calc(4.5rem+env(safe-area-inset-bottom))] pt-3 sm:px-6 sm:pt-4 lg:pt-8 lg:pb-10",
            useWideCanvas ? "max-w-none lg:px-8 xl:px-10" : "max-w-7xl lg:px-10",
          )}
        >
          {user && activeWorkspace && !permsLoading && !isStaff && (
            <WorkspaceTour
              key={`${user.userId}:${activeWorkspace.id}:${access?.tier}:${user.staffType}:${isStaff}`}
              userId={user.userId}
              storageKey={`waveos.tour.v1:${user.userId}:${activeWorkspace.id}:${access?.tier}:${user.staffType}:${isStaff}`}
              audience={
                isPublicOs
                  ? "the WaveOS tools included with your plan"
                  : isWeddingClient
                    ? "your wedding"
                    : "your projects"
              }
              planName={isPublicOs ? publicPlanName : undefined}
              destinations={guideDestinations}
            />
          )}
          {userError || workspaceError ? (
            <div role="alert" className="surface-card p-6">
              <h2 className="font-semibold">We couldn’t load your account</h2>
              <p className="mt-2 text-sm">Check your connection and try again.</p>
              <button
                type="button"
                className="mt-3 min-h-11 rounded-xl border border-border px-4"
                onClick={() => {
                  void retryUser();
                  retryWorkspace();
                }}
              >
                Try again
              </button>
            </div>
          ) : publicPaymentRequired && pathname !== "/settings" ? (
            <div className="surface-card p-8 text-center text-sm text-muted-foreground">
              Opening secure subscription setup…
            </div>
          ) : isWeddingClient && !WEDDING_ALLOWED_PATHS.includes(pathname) ? (
            <div className="surface-card p-8 text-center text-sm text-muted-foreground">
              Taking you back to your wedding overview…
            </div>
          ) : (
            children
          )}
        </div>
      </main>

      {createSheetOpen && showCreateFab && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-label="Create">
          <div
            className="absolute inset-0 bg-background/70 backdrop-blur"
            onClick={() => setCreateSheetOpen(false)}
          />
          <div className="absolute inset-x-0 bottom-0 rounded-t-3xl border-t border-border-strong bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border-strong" />
            <div className="mb-2 flex items-center justify-between gap-3 px-1">
              <p className="text-sm font-semibold text-foreground">Create</p>
              <button
                type="button"
                onClick={() => setCreateSheetOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-elevated text-muted-foreground"
                aria-label="Close create menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2" onClick={() => setCreateSheetOpen(false)}>
              {[
                { to: "/create", label: "Create Post", icon: Plus, show: true },
                {
                  to: "/content",
                  label: "Upload Media",
                  icon: Upload,
                  show: can("can_upload_media"),
                },
                {
                  to: "/creative-studio",
                  label: "Creative Studio",
                  icon: Wand2,
                  show: can("can_use_creative_studio"),
                },
                {
                  to: "/campaigns",
                  label: "Create Campaign",
                  icon: Megaphone,
                  show: can("can_use_campaign_manager"),
                },
              ]
                .filter((a) => a.show && allowsRoute(a.to))
                .map(({ to, label, icon: Icon }) => (
                  <Link
                    key={to}
                    to={to}
                    data-button-press
                    className="flex min-h-14 items-center gap-3 rounded-2xl border border-border bg-elevated px-3 text-sm font-medium text-foreground"
                  >
                    <Icon className="h-5 w-5 text-primary" />
                    {label}
                  </Link>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Mobile bottom nav */}
      <nav aria-label="Primary mobile navigation" className="mobile-classic-nav fixed inset-x-0 bottom-0 z-30 flex max-w-[100dvw] items-end justify-around rounded-t-2xl border-t border-cyan-200/10 bg-[#04172b]/92 px-1 pb-[max(.25rem,env(safe-area-inset-bottom))] pt-1 shadow-[var(--shadow-elevated)] backdrop-blur-xl lg:hidden">
        {(showCreateFab ? barNav.slice(0, 2) : barNav).map((item) => (
          <MobileNavLink key={`${item.to}#${item.hash ?? ""}`} item={item} />
        ))}
        {showCreateFab && (
          <>
            <button
              type="button"
              onClick={() => setCreateSheetOpen(true)}
              aria-label="Create"
              className="-mt-3 flex min-w-0 flex-1 flex-col items-center justify-start"
            >
              <span className="flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[var(--shadow-elevated)] ring-2 ring-background">
                <Plus className="size-6" strokeWidth={2.5} />
              </span>
            </button>
            {barNav.slice(2, 3).map((item) => (
              <MobileNavLink key={`${item.to}#${item.hash ?? ""}`} item={item} />
            ))}
          </>
        )}
        {!publicPaymentRequired && <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] leading-tight font-semibold text-muted-foreground"
          aria-label="Open all navigation"
        >
          <Menu className="size-[18px]" />
          More
        </button>}
      </nav>
    </div>
  );
}

function ManagedClientBanner() {
  const { data: user } = useCurrentUser();
  const { workspaces, activeWorkspace, setActiveWorkspaceId } = useWorkspace();

  if (!activeWorkspace || user?.staffType !== "media_manager") return null;

  const isStaffWorkspace = activeWorkspace.id === "11111111-1111-1111-1111-111111111111";

  return (
    <div className="border-b border-primary/30 bg-primary/10 px-3 py-2 sm:px-6 lg:px-10">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm text-foreground">
          <BriefcaseBusiness className="h-4 w-4 text-primary" />
          <span className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
            {isStaffWorkspace ? "Staff workspace" : "Managing client"}
          </span>
          <span className="font-semibold">{activeWorkspace.name}</span>
        </div>
        <label className="inline-flex items-center gap-2 rounded-full border border-primary/40 bg-background/60 px-3 py-1.5 text-xs font-semibold text-foreground">
          Switch client
          <select
            aria-label="Switch managed client"
            value={activeWorkspace.id}
            onChange={(event) => setActiveWorkspaceId(event.target.value)}
            className="max-w-48 bg-transparent text-sm font-medium outline-none"
          >
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.name}
              </option>
            ))}
          </select>
          <ChevronsUpDown className="h-4 w-4 text-primary" />
        </label>
      </div>
    </div>
  );
}

function NavGroup({ items, className }: { items: NavItem[]; className?: string }) {
  const location = useRouterState({ select: (r) => r.location });
  const { can, isLoading } = usePermissions();
  return (
    <ul className={cn("space-y-0.5", className)}>
      {items.map((item) => {
        const active = isCurrentNavItem(item, location);
        const Icon = item.icon;
        return (
          <li key={`${item.to}#${item.hash ?? ""}`}>
            <Link
              to={item.to}
              hash={item.hash}
              activeOptions={{ includeHash: true }}
              aria-current={active ? (item.hash ? "location" : "page") : undefined}
              data-button-press
              className={cn(
                "group flex min-h-12 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all",
                active
                  ? "bg-primary/12 text-foreground ring-1 ring-inset ring-primary/30"
                  : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
              )}
            >
              <Icon
                className={cn(
                  "h-[18px] w-[18px] transition-colors",
                  active ? "text-primary" : "text-muted-foreground group-hover:text-foreground",
                )}
              />
              <span className="min-w-0 flex-1">{item.label}</span>
              {!isLoading && item.feature && !can(item.feature) && (
                <Lock
                  className="ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground"
                  aria-label="Upgrade required"
                />
              )}
              {active && (
                <span className="ml-auto h-1.5 w-1.5 rounded-full bg-primary shadow-[0_0_8px] shadow-primary" />
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

// Approved DWM mobile grouping:
// Personal = DWM using WaveOS as a creator/user.
// Business = running Dream Wave Media.
// OS = administering the WaveOS platform.
// Routes and permissions stay unchanged; this only controls mobile organization.
const MOBILE_PERSONAL_PATHS = new Set([
  "/home",
  "/my-agent",
  "/create",
  "/social",
  "/creative-studio",
  "/video-maker",
  "/campaigns",
  "/analytics",
  "/competitive-intelligence",
  "/trending-now",
  "/brand-voice",
  "/content",
  "/calendar",
  "/approvals",
  "/deliveries",
]);
const MOBILE_BUSINESS_PATHS = new Set([
  ...ADMIN_SECTION_PATHS,
  "/clients",
  "/catalog",
  "/videographer",
  "/admin",
  "/tools",
]);
const MOBILE_OS_PATHS = new Set(["/os-data", "/saas-dashboard"]);

function MobileAdminNav({ items, onNavigate }: { items: NavItem[]; onNavigate: () => void }) {
  const location = useRouterState({ select: (r) => r.location });
  const [openGroups, setOpenGroups] = useState(() => new Set(["Personal", "Business"]));
  const orderedItems = (paths: Set<string>) =>
    [...paths].flatMap((path) => items.filter((item) => !item.hash && item.to === path));
  const groupedPaths = new Set([
    ...MOBILE_PERSONAL_PATHS,
    ...MOBILE_BUSINESS_PATHS,
    ...MOBILE_OS_PATHS,
  ]);
  const groups = [
    { label: "Personal", items: orderedItems(MOBILE_PERSONAL_PATHS) },
    { label: "Business", items: orderedItems(MOBILE_BUSINESS_PATHS) },
    { label: "OS", items: items.filter((i) => !i.hash && MOBILE_OS_PATHS.has(i.to)) },
    { label: "More", items: items.filter((i) => i.hash || !groupedPaths.has(i.to)) },
  ].filter((group) => group.items.length);

  return (
    <div className="space-y-2 py-2">
      {groups.map((group) => {
        const open = openGroups.has(group.label);
        return (
          <section
            key={group.label}
            className="overflow-hidden rounded-xl border border-cyan-200/10 bg-background/20"
          >
            <button
              type="button"
              className="flex min-h-11 w-full items-center justify-between px-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-primary/80"
              aria-expanded={open}
              aria-controls={`mobile-nav-${group.label.toLowerCase()}`}
              onClick={() =>
                setOpenGroups((current) => {
                  const next = new Set(current);
                  if (next.has(group.label)) next.delete(group.label);
                  else next.add(group.label);
                  return next;
                })
              }
            >
              {group.label}
              <ChevronDown
                className={cn(
                  "size-4 text-muted-foreground transition-transform",
                  open && "rotate-180",
                )}
              />
            </button>
            {open && (
              <ul
                id={`mobile-nav-${group.label.toLowerCase()}`}
                className="space-y-0.5 border-t border-cyan-200/10 p-1.5"
              >
                {group.items.map((item) => {
                  const active = isCurrentNavItem(item, location);
                  const Icon = item.icon;
                  const labels: Record<string, string> = {
                    ...ADMIN_SECTION_LABELS,
                    "/social": "Social Media",
                    "/analytics": "Analytics",
                    "/competitive-intelligence": "Competitive Intelligence",
                    "/content": "Content",
                    "/templates": "Documents",
                    "/admin": "Staff/Admin",
                  };
                  const label = labels[item.to] ?? item.label;
                  return (
                    <li key={`${item.to}#${item.hash ?? ""}`} className="min-w-0">
                      <Link
                        to={item.to}
                        hash={item.hash}
                        activeOptions={{ includeHash: true }}
                        aria-current={active ? (item.hash ? "location" : "page") : undefined}
                        onClick={onNavigate}
                        data-button-press
                        className={cn(
                          "grid min-h-11 min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded-lg px-2 py-1 text-xs font-medium leading-tight transition-colors",
                          active
                            ? "bg-primary/12 text-foreground ring-1 ring-inset ring-primary/30"
                            : "text-muted-foreground hover:bg-surface/60 hover:text-foreground",
                        )}
                      >
                        <Icon className={cn("h-4 w-4 shrink-0", active ? "text-primary" : "")} />
                        <span className="min-w-0 whitespace-normal break-words">{label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

function MobileNavLink({ item }: { item: NavItem }) {
  const location = useRouterState({ select: (r) => r.location });
  const active = isCurrentNavItem(item, location);
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      hash={item.hash}
      activeOptions={{ includeHash: true }}
      aria-current={active ? (item.hash ? "location" : "page") : undefined}
      data-button-press
      className={cn(
        "flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-center text-[11px] leading-tight font-semibold",
        active ? "text-primary" : "text-muted-foreground",
      )}
    >
      <Icon className="size-[18px] shrink-0" />
      {item.label}
    </Link>
  );
}

function WorkspaceSwitcher() {
  const { workspaces, activeWorkspace, error, isLoading, retry } = useWorkspace();
  const { data: user } = useCurrentUser();
  const branding = useWorkspaceBranding(activeWorkspace?.id);

  if (error || isLoading)
    return (
      <div className="p-3 text-xs">
        {isLoading ? (
          "Loading workspaces…"
        ) : (
          <button type="button" className="min-h-11" onClick={retry}>
            Could not load workspaces. Try again
          </button>
        )}
      </div>
    );
  if (!workspaces.length) {
    return (
      <div className="mx-3 mt-2 rounded-xl border border-border bg-surface/60 p-3 text-xs text-muted-foreground">
        <div className="mb-1 font-medium text-foreground">
          {user?.isStaff ? "Staff workspace unavailable" : "No workspace yet"}
        </div>
        {user?.isStaff
          ? "Your staff account is active. Ask an admin to confirm access to the Dream Wave Media workspace."
          : "WaveOS is invite-only. Your Dream Wave Media account manager will send your activation link."}
      </div>
    );
  }

  return (
    <div className="mx-3 mt-2">
      <div className="flex w-full items-center gap-3 rounded-xl border border-border bg-surface/60 px-3 py-2.5 text-left">
        {branding.data?.logoUrl ? (
          <WorkspaceBrandmark
            logoUrl={branding.data.logoUrl}
            name={activeWorkspace?.name ?? "Workspace"}
            className="h-8 w-8 rounded-lg shadow-none"
          />
        ) : (
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary/40 to-primary-glow/40 text-xs font-bold text-primary-foreground ring-1 ring-primary/30">
            {activeWorkspace?.name.slice(0, 2).toUpperCase() ?? "WS"}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-foreground">
            {activeWorkspace?.name ?? "Select workspace"}
          </div>
          <div className="truncate text-[10px] uppercase tracking-wider text-muted-foreground">
            {user?.staffType === "media_manager" &&
            activeWorkspace?.id !== "11111111-1111-1111-1111-111111111111"
              ? "Managing client"
              : user?.isStaff
                ? "Staff account"
                : "Your account"}
            {activeWorkspace?.is_demo && " · Demo"}
          </div>
        </div>
      </div>
    </div>
  );
}

function UserFooter({ onExitClientView }: { onExitClientView?: () => void }) {
  const { data: user } = useCurrentUser();
  const { activeWorkspace, setActiveWorkspaceId } = useWorkspace();
  const impersonate = useImpersonateClient();
  const navigate = useNavigate();
  const qc = useQueryClient();

  async function exitClientView() {
    await qc.cancelQueries();
    impersonate.disable();
    setActiveWorkspaceId("11111111-1111-1111-1111-111111111111");
    qc.clear();
    onExitClientView?.();
    toast.success("Returned to staff view");
    navigate({ to: "/clients", replace: true });
  }

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    clearAuthenticatedBrowserState();
    await supabase.auth.signOut();
    toast.success("Signed out");
    navigate({ to: "/auth", replace: true });
  }

  const displayName =
    impersonate.on || (!user?.isStaff && activeWorkspace?.businessNameOnly)
      ? (activeWorkspace?.name ?? "Client preview")
      : accountDisplayName({
          firstName: user?.firstName,
          lastName: user?.lastName,
          email: user?.email,
          fallback: "WaveOS user",
        });
  const visibleEmail = visibleAccountEmail(user?.email);
  const staffPosition = user?.isStaff
    ? user.isDreamWaveOwner
      ? "Admin"
      : user.staffType === "media_manager"
        ? "Social Manager"
        : user.staffType === "sales"
          ? "Sales"
          : user.staffType === "crew"
            ? "Crew"
            : "Staff"
    : null;

  return (
    <div className="border-t border-border/80 p-3">
      <div className="flex items-center gap-3 rounded-lg px-2 py-1.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-elevated text-xs font-semibold text-foreground ring-1 ring-border">
          {(user?.firstName?.[0] ?? user?.email?.[0] ?? "?").toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-medium text-foreground">{displayName}</div>
          <div className="truncate text-[10px] text-muted-foreground">
            {impersonate.on
              ? "Client preview"
              : staffPosition
                ? `${staffPosition} · Staff`
                : (visibleEmail ?? "Client account")}
          </div>
        </div>
        <NotificationsBell />
        {impersonate.on ? (
          <button
            type="button"
            onClick={() => void exitClientView()}
            className="inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2 py-1.5 text-[10px] font-semibold text-primary hover:bg-primary/20"
            aria-label="Exit client view"
          >
            <LogOut className="h-3.5 w-3.5" /> Exit
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void signOut()}
            className="rounded-md p-1.5 text-muted-foreground hover:bg-elevated hover:text-foreground"
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
