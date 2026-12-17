import { buildAuthHeaders, parseSuccessResponse, throwResponseError } from '@repo/store';
import { router } from 'expo-router';

import { authService } from '@/lib/auth/auth-service';

export const fetchWithAuth = async <T>(
  url: string,
  options: RequestInit = {},
  handleEmptyResponse = false,
): Promise<T> => {
  const token = await authService.getToken();
  const headers = buildAuthHeaders(options.headers, token);

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (!response.ok) {
    if (response.status === 401) {
      await authService.logout();
      router.replace('/(auth)/login');
    }
    await throwResponseError(response);
  }

  return await parseSuccessResponse<T>(response, handleEmptyResponse);
};
