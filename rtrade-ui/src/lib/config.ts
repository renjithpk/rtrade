export const BASE_URL = import.meta.env.VITE_API_BASE || "http://127.0.0.1:8000";

// Default timezone for responses and requests. Can be overridden via
// VITE_DEFAULT_TZ environment variable (IANA name, e.g. "Asia/Kolkata").
export const DEFAULT_TIMEZONE = import.meta.env.VITE_DEFAULT_TZ || "Asia/Kolkata";

// Development-only CSV provider configuration for backend headers
// When debug=1 in URL, we set X-Provider: csv automatically and optionally
// pass these paths if provided via env.
export const DEV_CSV_DATA_DIR = import.meta.env.VITE_CSV_DATA_DIR || "";
export const DEV_SYMBOLS_CSV = import.meta.env.VITE_SYMBOLS_CSV || "";