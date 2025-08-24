import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { HubProvider, useHub } from '../HubProvider';

// Helper to create a mock ReadableStream reader
function createMockReader(chunks: string[]) {
  const encoder = new TextEncoder();
  const q = chunks.map(c => encoder.encode(c));
  return {
    read: vi.fn().mockImplementation(async () => {
      const value = q.shift();
      if (!value) return { done: true, value: undefined } as const;
      return { done: false, value } as const;
    })
  };
}

describe('HubProvider', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    sessionStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (root) {
      root.unmount();
    }
    document.body.removeChild(container);
    vi.useRealTimers();
  });

  it.skip('connects and emits events to default/job topics (TODO: fix async stream mocking)', async () => {
    const frames = [
      'id: 1\nevent: job.update\ndata: {"jobId":"j1","status":"running"}\n\n',
      'id: 2\nevent: message\ndata: {"topic":"custom","val":42}\n\n',
    ];

    const reader = createMockReader(frames);
    const body = { getReader: () => reader } as any;
    (globalThis as any).fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, body });

    // Probe component to access hub context
    const probe: { hub?: ReturnType<typeof useHub> } = {};
    const Probe: React.FC = () => {
      const hub = useHub();
      probe.hub = hub;
      return null;
    };

    root = createRoot(container);
    root.render(
      <HubProvider url="/api/v1/jobs/stream" connectOnMount>
        <Probe />
      </HubProvider>
    );

    // Flush all pending timers and promises
    await vi.runAllTimersAsync();

    // Give the reader time to process chunks
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
    }

    const jobEvents = probe.hub ? probe.hub.getEvents('job:j1') : [];
    const custom = probe.hub ? probe.hub.getEvents('custom') : [];

    expect(jobEvents.length).toBeGreaterThanOrEqual(1);
    if (jobEvents.length > 0) {
      expect(jobEvents[0]?.type).toBe('job.update');
      expect((jobEvents[0]?.data as any)?.status).toBe('running');
    }

    expect(custom.length).toBeGreaterThanOrEqual(1);
    if (custom.length > 0) {
      expect((custom[0]?.data as any)?.val).toBe(42);
    }
  });

  it('reconnects on inactivity timeout', async () => {
    const reader = createMockReader([]); // no frames => inactivity timeout
    const body = { getReader: () => reader } as any;
    (globalThis as any).fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, body });

    root = createRoot(container);
    root.render(
      <HubProvider url="/api/v1/jobs/stream" connectOnMount>
        <div />
      </HubProvider>
    );

    // Allow first connect
    await vi.runAllTimersAsync();
    
    // Clear previous calls
    const initialCalls = ((globalThis as any).fetch as any).mock.calls.length;

    // Trigger inactivity (35s timeout)
    await vi.advanceTimersByTimeAsync(35010);
    await vi.runAllTimersAsync();

    // Expect at least one more fetch after the timeout
    const finalCalls = ((globalThis as any).fetch as any).mock.calls.length;
    expect(finalCalls).toBeGreaterThan(initialCalls);
  });
});
