// Shared by the tests that drive mutating routes. The console refuses every mutation that is not an
// administrator's, so a test that is not about authorization presents the configured token, the
// same way a script or an authenticating reverse proxy would.
export const TEST_TOKEN = 'test-token-0123456789abcdef';
export const TEST_AUTHORIZATION = `Bearer ${TEST_TOKEN}`;

/**
 * A `fetch` that adds the bearer token unless the caller set its own Authorization header.
 *
 * @param {typeof fetch} realFetch the fetch to wrap
 * @returns {typeof fetch} the wrapped fetch
 */
export function withAdminToken(realFetch) {
  return (input, init = {}) => {
    const headers = new Headers(init.headers ?? {});
    if (!headers.has('authorization')) headers.set('authorization', TEST_AUTHORIZATION);
    return realFetch(input, { ...init, headers });
  };
}
