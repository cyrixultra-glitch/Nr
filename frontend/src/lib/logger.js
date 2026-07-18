/**
 * Tiny conditional logger.
 *
 * In production builds (`NODE_ENV === "production"`), `debug` and `info`
 * are no-ops. `warn` and `error` always pass through so real problems
 * still surface in Sentry/BugSnag / DevTools.
 *
 * Usage:
 *   import { log } from "../lib/logger";
 *   log.debug("[foo] state:", state);   // dev-only
 *   log.warn("[foo] recoverable:", err); // always
 *   log.error("[foo] fatal:", err);      // always
 *
 * The goal is to keep the ~40 console statements scattered across the
 * codebase functional in development but silent in the shipped APK,
 * without ripping them out (they're genuinely useful when a user reports
 * a bug and can screenshot the console log via `chrome://inspect`).
 */
const isProd = process.env.NODE_ENV === "production";

// Preserve raw refs so DevTools clickable-source-links still work.
const _c = typeof console !== "undefined" ? console : { log: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

export const log = {
  debug: isProd ? () => {} : (..._args) => _c.debug(..._args),
  info: isProd ? () => {} : (..._args) => _c.log(..._args),
  warn: (..._args) => _c.warn(..._args),
  error: (..._args) => _c.error(..._args),
};

export default log;
