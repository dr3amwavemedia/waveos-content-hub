type StaffType = "sales" | "media_manager" | "crew" | null | undefined;

const TEAM_ALLOWED_ROUTES = [
  "/home", "/my-agent", "/updates", "/deliveries", "/crm", "/approvals", "/vision-studio", "/projects",
];

const CREW_ALLOWED_ROUTES = [
  "/my-agent", "/videographer", "/vision-board", "/calendar", "/content", "/deliveries", "/projects",
];

const MEDIA_MANAGER_ALLOWED_ROUTES = [
  ...TEAM_ALLOWED_ROUTES,
  "/social", "/content", "/calendar", "/create", "/analytics", "/creative-studio",
  "/video-maker", "/campaigns", "/competitive-intelligence", "/social-accounts", "/brand-voice",
];

export function isStaffRouteAllowed(pathname: string, staffType: StaffType) {
  const allowed = staffType === "crew"
    ? CREW_ALLOWED_ROUTES
    : staffType === "media_manager"
      ? MEDIA_MANAGER_ALLOWED_ROUTES
      : TEAM_ALLOWED_ROUTES;
  return allowed.some((route) => pathname === route || pathname.startsWith(route + "/"));
}

export function isWorkspaceNavigationAllowed(
  user: { isStaff: boolean; isDreamWaveOwner: boolean; staffType: StaffType } | undefined,
  pathname: string,
) {
  return !user?.isStaff || user.isDreamWaveOwner || isStaffRouteAllowed(pathname, user.staffType);
}
