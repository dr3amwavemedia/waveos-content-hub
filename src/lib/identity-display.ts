const HIDDEN_INTERNAL_EMAILS = new Set(["dr3amwavemedia@gmail.com"]);

export function visibleAccountEmail(email: string | null | undefined) {
  const normalized = email?.trim().toLowerCase();
  if (!normalized || HIDDEN_INTERNAL_EMAILS.has(normalized)) return null;
  return email!.trim();
}

export function accountDisplayName({
  firstName,
  lastName,
  email,
  fallback,
}: {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  fallback: string;
}) {
  return (
    [firstName, lastName].filter(Boolean).join(" ").trim() ||
    visibleAccountEmail(email) ||
    fallback
  );
}

function firstWord(value: string | null | undefined) {
  return value?.trim().split(/\s+/)[0] || null;
}

/**
 * One resolver for the name WaveOS greets and labels a signed-in account with.
 * A client's personal name always comes first. The business (workspace) name
 * is only a fallback when the profile has no personal name and the workspace
 * opted into business naming; otherwise it is returned separately as a
 * company label. Staff are always identified by their own profile.
 */
export function resolveAccountIdentity({
  firstName,
  lastName,
  email,
  isStaff,
  workspaceName,
  businessNameOnly,
  fallback,
}: {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  isStaff?: boolean | null;
  workspaceName?: string | null;
  businessNameOnly?: boolean | null;
  fallback: string;
}) {
  const personalName = [firstName, lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
  const businessName =
    !isStaff && businessNameOnly === true ? workspaceName?.trim() || null : null;

  return {
    displayName: personalName || businessName || visibleAccountEmail(email) || fallback,
    greetingName: firstWord(firstName) || firstWord(personalName) || businessName,
    companyLabel: personalName && businessName && businessName !== personalName ? businessName : null,
  };
}
