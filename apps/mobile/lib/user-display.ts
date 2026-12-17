interface DisplayableUser {
  name?: string | null;
  email?: string | null;
}

/** First letter of the email, upper-cased; `?` when there is none. */
export const userInitial = (user: DisplayableUser | null | undefined) => user?.email?.[0]?.toUpperCase() ?? '?';

/** The name, else the local part of the email. */
export const userDisplayName = (user: DisplayableUser | null | undefined) =>
  user?.name ?? user?.email?.split('@')[0];
