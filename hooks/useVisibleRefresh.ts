'use client';

import { useEffect } from 'react';

// Poll only visible pages. A focus and a visibilitychange often arrive together.
export function useVisibleRefresh(load: () => Promise<void>, enabled = true, interval = 60_000, initial = true) {
  useEffect(() => {
    if (!enabled) return;
    let busy = false;
    let lastStart = -Infinity;
    async function refresh() {
      if (document.hidden || busy || performance.now() - lastStart < 1000) return;
      busy = true;
      lastStart = performance.now();
      try { await load(); } finally { busy = false; }
    }
    if (initial) void refresh();
    const timer = window.setInterval(refresh, interval);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [load, enabled, interval, initial]);
}
