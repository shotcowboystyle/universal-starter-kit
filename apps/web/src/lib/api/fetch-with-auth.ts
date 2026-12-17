import { buildAuthHeaders, parseSuccessResponse, throwResponseError } from '@repo/store';

/**
 * Helper function to handle fetch requests with authentication
 * This is a shared utility used by all API clients
 */
export const fetchWithAuth = async <T>(
  url: string,
  options: RequestInit = {},
  handleEmptyResponse = false,
): Promise<T> => {
  const token = localStorage.getItem('auth_token');
  const headers = buildAuthHeaders(options.headers, token);

  const response = await fetch(url, {
    ...options,
    // Still include for cookie fallback
    credentials: 'include',
    headers,
  });

  if (!response.ok) {
    await throwResponseError(response);
  }

  return await parseSuccessResponse<T>(response, handleEmptyResponse);
};
