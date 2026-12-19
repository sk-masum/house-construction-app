// Copy to environment.development.ts (git-ignored) and fill in real values for local development.
// The browser sends this token to Turso directly, so it is visible to anyone who runs the app.
export const environment = {
  production: false,
  tursoUrl: 'libsql://your-database-your-org.turso.io',
  tursoToken: 'replace-with-a-token',
};
