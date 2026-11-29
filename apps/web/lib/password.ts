// The server enforces these rules: apps/server/src/lib/password-policy.ts.
export const MIN_PASSWORD_LENGTH = 10;
export const passwordHint = `At least ${MIN_PASSWORD_LENGTH} characters, with letters and a number or symbol.`;
