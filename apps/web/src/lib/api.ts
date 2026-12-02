import { createApiClient } from '@capital-care/shared';
import { getSession, refreshSession, sessionExpired } from './session';

/** The API client of the signed-in user: the token comes from the in-memory session. */
export const api = createApiClient({
  baseUrl: '',
  getAccessToken: () => getSession().accessToken,
  refreshAccessToken: refreshSession,
  onSessionExpired: sessionExpired,
});
