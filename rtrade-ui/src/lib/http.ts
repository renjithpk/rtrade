import axios from "axios";
import { BASE_URL } from "./config";

export const http = axios.create({ baseURL: BASE_URL });

// Normalize error shape
export function getErrorMessage(err: any): string {
  return err?.response?.data?.detail || err?.message || "Request failed";
}