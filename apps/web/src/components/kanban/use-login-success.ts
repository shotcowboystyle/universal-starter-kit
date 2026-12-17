import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { usePathname, useRouter } from '@/i18n/navigation';
import { AuthService } from '@/lib/auth/auth-service';
import { useAuthStore } from '@/stores/auth-store';
import { useWorkspaceStore } from '@/stores/workspace-store';

/**
 * Finishes an OAuth-style login: when the URL carries `login_success=true`,
 * fetches the fresh session, seeds the auth/workspace stores, refreshes the
 * boards and strips the one-shot param. Returns whether that is in flight.
 */
export const useLoginSuccess = (refresh: () => Promise<unknown>): boolean => {
  const [isProcessingLogin, setIsProcessingLogin] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tLogin = useTranslations('login');
  const { setUserInfo } = useWorkspaceStore();
  const { setSession } = useAuthStore();

  useEffect(() => {
    const completeLogin = async () => {
      // Always fetch fresh session to ensure we have the latest data
      const session = await AuthService.getSession();
      const sessionUser = session?.user;
      if (session === null || sessionUser?._id === undefined || sessionUser._id === '') {
        throw new Error('Failed to get user session');
      }
      // Update both auth and workspace stores with the user info
      setSession(session);
      setUserInfo(sessionUser.email, sessionUser._id);

      // Manually trigger boards data refresh after user info is set
      await refresh();
      toast.success(tLogin('success'));

      // Clean up URL
      const params = new URLSearchParams(searchParams.toString());
      params.delete('login_success');
      const query = params.toString();
      // oxlint-disable-next-line react-doctor/nextjs-no-client-side-redirect -- strips the one-shot login_success param from the URL after processing
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    };

    const processLogin = async () => {
      if (searchParams.get('login_success') !== 'true') {
        return;
      }
      try {
        setIsProcessingLogin(true);
        await completeLogin();
      } catch (error) {
        console.error('Error processing login:', error instanceof Error ? error : new Error(String(error)));
        toast.error(tLogin('error'));
      }
      setIsProcessingLogin(false);
    };

    void processLogin();
  }, [searchParams, router, pathname, tLogin, setSession, setUserInfo, refresh]);

  return isProcessingLogin;
};
