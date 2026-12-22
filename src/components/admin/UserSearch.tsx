"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { t } from "@/lib/copy";

/**
 * The search over the users table. The table filters on the server (the list
 * holds 200 rows; the search covers every account), and this only keeps the
 * address in step as the admin types — a short pause after the last key, so
 * one word is one request rather than five.
 *
 * A plain GET form underneath, so Enter and a page without JavaScript work the
 * same way, and the search lives in the URL.
 */
export function UserSearch({ initial }: { initial: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const id = window.setTimeout(() => {
      const q = value.trim();
      router.replace(
        q ? `/admin?tab=users&q=${encodeURIComponent(q)}` : "/admin?tab=users",
        { scroll: false },
      );
    }, 300);
    return () => window.clearTimeout(id);
  }, [value, router]);

  return (
    <form role="search" action="/admin" method="get" className="mb-5">
      <input type="hidden" name="tab" value="users" />
      <label className="block">
        <span className="sr-only">{t.admin.userSearch}</span>
        <input
          type="search"
          name="q"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={t.admin.userSearch}
          autoComplete="off"
          className="border-line bg-surface text-ink placeholder:text-muted focus:border-accent h-11 w-full border px-4 text-sm transition-colors outline-none md:max-w-md"
        />
      </label>
    </form>
  );
}
