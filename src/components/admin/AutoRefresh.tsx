"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Re-renders the page every few seconds while `active`, so a lot's status on
 * the dashboard moves on its own — "Шууд" turns into the result the moment
 * the lot ends, without anyone reloading. Paused while the tab is hidden.
 *
 * `router.refresh()` re-runs the Server Components and keeps client state, so
 * a form half filled in stays as it is.
 */
export function AutoRefresh({
  active,
  everyMs = 4000,
}: {
  active: boolean;
  everyMs?: number;
}) {
  const router = useRouter();

  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, everyMs);
    return () => window.clearInterval(id);
  }, [active, everyMs, router]);

  return null;
}
