/**
 * Hiking as the fake auth service (the auth client's testing kit) knows it in the Worker tests, which reach the Worker
 * at https://hiking.test. No Node imports, so the tests can use it too.
 */
export const TEST_APP = {
  clientId: "hiking",
  clientSecret: "hiking-secret-for-the-tests-only-0123456789",
  redirectUris: ["https://hiking.test/auth/callback"],
};
