import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { tryParseJSON } from "./sse";

export type HubStatus = "idle" | "connecting" | "open" | "error";

export interface HubEvent {
  id?: number;
  type: string; // SSE event type (or 'message' if missing)
  raw: string;  // raw data string
  data: unknown; // JSON-parsed if possible, else raw string
}

export interface HubProviderProps {
  url: string;
  credentials?: RequestCredentials; // 'include' | 'same-origin' | 'omit'
  resumeKey?: string; // storage key for lastEventId persistence
  connectOnMount?: boolean;
}

interface HubContextValue {
  status: HubStatus;
  error: string | null;
  lastEventId: number | null;
  subscribe(topic: string, handler: (e: HubEvent) => void): () => void;
  getEvents(topic: string, opts?: { types?: string[]; limit?: number }): HubEvent[];
  clear(topic?: string): void;
}

const HubContext = createContext<HubContextValue | undefined>(undefined);

// Simple ring buffer per topic to bound memory
class Ring<T> {
  private buf: T[] = [];
  private cap: number;
  constructor(cap: number) { this.cap = cap; }
  push(x: T) {
    this.buf.push(x);
    if (this.buf.length > this.cap) {
      this.buf.splice(0, this.buf.length - this.cap);
    }
  }
  toArray() { return this.buf.slice(); }
  clear() { this.buf = []; }
}

export function HubProvider({ url, credentials = 'include', resumeKey = 'hub:lastEventId', connectOnMount = true, children }: React.PropsWithChildren<HubProviderProps>) {
  const [status, setStatus] = useState<HubStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [lastEventId, setLastEventId] = useState<number | null>(() => {
    const s = sessionStorage.getItem(resumeKey);
    const v = s ? Number(s) : NaN;
    return Number.isFinite(v) ? v : null;
  });

  const topicsRef = useRef<Map<string, Ring<HubEvent>>>(new Map());
  const subsRef = useRef<Map<string, Set<(e: HubEvent) => void>>>(new Map());
  const eventSourceRef = useRef<EventSource | null>(null);
  const isMountedRef = useRef(true);
  const activityTimerRef = useRef<number | null>(null);

  const emitToTopic = useCallback((topic: string, ev: HubEvent) => {
    let ring = topicsRef.current.get(topic);
    if (!ring) {
      ring = new Ring<HubEvent>(5000);
      topicsRef.current.set(topic, ring);
    }
    ring.push(ev);
    const subs = subsRef.current.get(topic);
    if (subs) {
      subs.forEach(fn => {
        try { fn(ev); } catch { /* no-op */ }
      });
    }
  }, []);



  const scheduleActivityTimeout = useCallback(() => {
    if (activityTimerRef.current) window.clearTimeout(activityTimerRef.current);
    // If no data/heartbeats within 35s, reconnect
    activityTimerRef.current = window.setTimeout(() => {
      if (eventSourceRef.current) eventSourceRef.current.close();
    }, 35000);
  }, []);

  const connect = useCallback(() => {
    if (!isMountedRef.current) return;
    if (eventSourceRef.current) eventSourceRef.current.close();
    setStatus('connecting');
    setError(null);
    try {
      const u = new URL(url, window.location.origin);
      if (lastEventId != null && Number.isFinite(lastEventId)) {
        u.searchParams.set('lastEventId', String(lastEventId));
      }
      const eventSource = new EventSource(u.toString(), { withCredentials: credentials === 'include' });
      eventSourceRef.current = eventSource;

      // Handle the close event from server shutdown
      eventSource.addEventListener('close', () => {
        console.log('Server is shutting down, closing connection');
        eventSource.close();
      });

      eventSource.onopen = () => {
        setStatus('open');
        setError(null);
        scheduleActivityTimeout();
      };
      eventSource.onmessage = (event) => {
        if (event.lastEventId) {
          const idNum = Number(event.lastEventId);
          if (Number.isFinite(idNum)) {
            setLastEventId(idNum);
            sessionStorage.setItem(resumeKey, String(idNum));
          }
        }
        scheduleActivityTimeout();
        const type = event.type || 'message';
        const data = tryParseJSON(event.data);
        let topic = 'default';
        if (data && typeof data === 'object') {
          const d = data as Record<string, unknown>;
          if (typeof d.topic === 'string') topic = d.topic;
          else if (typeof d.jobId === 'string') topic = `job:${d.jobId}`;
        }
        emitToTopic(topic, {
          id: event.lastEventId ? Number(event.lastEventId) : undefined,
          type,
          raw: event.data,
          data,
        });
      };
      // Also handle errors to close on connection issues
      eventSource.onerror = (event) => {
        console.error('EventSource error:', event);
        setStatus('error');
        setError('SSE error');
        eventSource.close();
      };
    } catch (e) {
      setStatus('error');
      setError((e as Error)?.message || 'SSE error');
    }
  }, [credentials, emitToTopic, lastEventId, resumeKey, scheduleActivityTimeout, url]);

  useEffect(() => {
    isMountedRef.current = true;
    if (connectOnMount) connect();
    return () => {
      isMountedRef.current = false;
      if (eventSourceRef.current) eventSourceRef.current.close();
      if (activityTimerRef.current) window.clearTimeout(activityTimerRef.current);
    };
  }, [connect, connectOnMount]);

  const subscribe = useCallback<HubContextValue['subscribe']>((topic, handler) => {
    let set = subsRef.current.get(topic);
    if (!set) { set = new Set(); subsRef.current.set(topic, set); }
    set.add(handler);
    return () => { set!.delete(handler); };
  }, []);

  const getEvents = useCallback<HubContextValue['getEvents']>((topic, opts) => {
    const ring = topicsRef.current.get(topic);
    if (!ring) return [];
    const arr = ring.toArray();
    if (!opts) return arr;
    const { types, limit } = opts;
    let out = arr;
    if (types && types.length) out = out.filter(e => types.includes(e.type));
    if (limit && limit > 0 && out.length > limit) out = out.slice(out.length - limit);
    return out;
  }, []);

  const clear = useCallback<HubContextValue['clear']>((topic) => {
    if (!topic) { topicsRef.current = new Map(); return; }
    const ring = topicsRef.current.get(topic);
    if (ring) ring.clear();
  }, []);

  const value = useMemo<HubContextValue>(() => ({
    status,
    error,
    lastEventId,
    subscribe,
    getEvents,
    clear,
  }), [clear, error, getEvents, lastEventId, status, subscribe]);

  return <HubContext.Provider value={value}>{children}</HubContext.Provider>;
}

export function useHub(): HubContextValue {
  const ctx = useContext(HubContext);
  if (!ctx) throw new Error('useHub must be used within HubProvider');
  return ctx;
}
