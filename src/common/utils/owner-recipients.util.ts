type Recipient = { email: string };

/**
 * Company notices go to the owner plus the acting/inviting admin, once per email, never to the person who
 * triggered the event. `fallback` (e.g. all active admins) is used only when neither owner nor actor is known.
 */
export function resolveOwnerRecipients<T extends Recipient>({
  owner,
  actor,
  fallback = [],
  excludeEmail,
}: {
  owner: T | null | undefined;
  actor: T | null | undefined;
  fallback?: T[];
  excludeEmail?: string | null;
}): T[] {
  const candidates = owner || actor ? [owner, actor] : fallback;
  const seen = new Set(excludeEmail ? [excludeEmail.toLowerCase()] : []);

  return candidates.filter((recipient): recipient is T => {
    const email = recipient?.email?.toLowerCase();

    if (!email || seen.has(email)) {
      return false;
    }

    seen.add(email);
    return true;
  });
}
