/** What an auth strategy adds to every request. */
export type RequestAuth = {
  readonly credentials: 'same-origin' | 'omit';
  readonly headers: Readonly<Record<string, string>>;
};

/** Asked before each request, so a rotated or removed token takes effect immediately. */
export type AuthStrategy = () => Promise<RequestAuth>;

/** Web: the browser attaches the session cookie; web and API share one origin (ADR 0010). */
export const cookieAuth: AuthStrategy = () =>
  Promise.resolve({ credentials: 'same-origin', headers: {} });

/**
 * Native: the session token travels as `Authorization: Bearer` and no cookies are sent
 * (ADR 0005). Without a token the request goes out unauthenticated.
 */
export const bearerAuth =
  (getToken: () => Promise<string | undefined>): AuthStrategy =>
  async () => {
    const token = await getToken();
    return {
      credentials: 'omit',
      headers: token === undefined ? {} : { Authorization: `Bearer ${token}` },
    };
  };
