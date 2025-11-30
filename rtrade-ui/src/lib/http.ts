import axios from "axios";
import { BASE_URL } from "./config";
import logger from "./logger";

export const http = axios.create({ baseURL: BASE_URL });

// Add basic interceptors for debug logging
http.interceptors.request.use((config) => {
  // When ?debug=1 is present, pass provider=csv as a query param instead of headers.
  try {
    if (typeof window !== 'undefined') {
      const debug = new URLSearchParams(window.location.search).get('debug') === '1';
      if (debug) {
        const existing = config.params ?? {};
        config.params = { ...existing, provider: (existing as Record<string, unknown>).provider ?? 'csv' };
      }
    }
  } catch {
    // no-op
  }
  logger.debug("HTTP Request", { url: config.url, method: config.method, baseURL: config.baseURL, params: config.params, data: config.data });
  return config;
});

http.interceptors.response.use(
  (response) => {
    logger.debug("HTTP Response", { url: response.config?.url, status: response.status, dataPreview: preview(response.data) });
    return response;
  },
  (error) => {
    logger.error("HTTP Error", error);
    throw error;
  }
);

function preview(data: unknown) {
  try {
    if (data == null) return data;
    if (Array.isArray(data)) return { type: 'array', length: data.length };
    if (typeof data === 'object') return { keys: Object.keys(data), sample: JSON.stringify(data).slice(0, 200) + '…' };
    return String(data).slice(0, 200);
  } catch {
    return '<unserializable>';
  }
}

// Normalize error shape
export function getErrorMessage(err: unknown): string {
  // Narrow unknown to common axios-like shapes
  const e = err as { response?: { data?: { detail?: string } }; message?: string } | undefined;
  return e?.response?.data?.detail || e?.message || "Request failed";
}