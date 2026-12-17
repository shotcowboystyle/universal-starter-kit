interface AuthRedirectState {
  hasSession: boolean;
  inAuthGroup: boolean;
}

/** Where to send the user so the route group matches their auth state; null when already in the right place. */
export const authRedirectTarget = ({ hasSession, inAuthGroup }: AuthRedirectState) => {
  if (!hasSession && !inAuthGroup) {
    return '/(auth)/login';
  }
  if (hasSession && inAuthGroup) {
    return '/(tabs)';
  }
  return null;
};
