"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { t } from "@/lib/copy";
import { NOTICE_STORAGE_KEY, NOTICE_VERSION } from "@/lib/legal";

/*
 * The pages the notice points to. It stays away from them, so that following
 * one of its own links does not land on a page it covers up.
 */
const READABLE_UNDER_NOTICE = ["/terms", "/privacy", "/rules"];

/*
 * Accepted or not, read from storage the way useFocusMode reads its setting:
 * `useSyncExternalStore`, so the server and the hydrating render agree (no
 * notice) and the stored answer takes over straight after. The last answer
 * given in this tab is kept in memory too, for a browser whose storage throws.
 */
const listeners = new Set<() => void>();
let memory: boolean | null = null;

function accepted(): boolean {
  if (memory !== null) return memory;
  try {
    return localStorage.getItem(NOTICE_STORAGE_KEY) === NOTICE_VERSION;
  } catch {
    return false;
  }
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  // Accepted in another tab: this one closes too.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== NOTICE_STORAGE_KEY) return;
    memory = null;
    onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function accept(): void {
  memory = true;
  try {
    localStorage.setItem(NOTICE_STORAGE_KEY, NOTICE_VERSION);
  } catch {
    /* Not remembered; it is still closed for this visit. */
  }
  for (const listener of listeners) listener();
}

/**
 * "Your participation, your responsibility" — once per browser, on the first
 * visit to any page but the documents it links to.
 *
 * Every press costs points that do not come back, and the notice says so
 * before anyone has spent any. Accepting is remembered in localStorage against
 * NOTICE_VERSION, so a materially changed notice is shown again.
 *
 * Nothing is rendered on the server: the page underneath is what crawlers and
 * the first paint get, and the dialog opens over it once the browser has said
 * whether it was accepted before. Escape does not dismiss it — the button is
 * the answer. A browser that refuses storage sees it once per visit.
 */
export function EntryNotice() {
  const pathname = usePathname();
  const ref = useRef<HTMLDialogElement>(null);
  const acceptRef = useRef<HTMLButtonElement>(null);
  const done = useSyncExternalStore(subscribe, accepted, () => true);
  const open = !done && !READABLE_UNDER_NOTICE.includes(pathname);

  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog || dialog.open) return;
    dialog.showModal();
    /* showModal focuses the first link; the answer is the button. (React's
       autoFocus is not the HTML attribute the dialog looks for.) */
    acceptRef.current?.focus();
    /* The page behind must not scroll under a modal it cannot reach. */
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = before;
      if (dialog.open) dialog.close();
    };
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      aria-labelledby="entry-notice-title"
      aria-describedby="entry-notice-body"
      onCancel={(e) => e.preventDefault()}
      className="quick-view entry-notice max-w-lg"
    >
      <div className="p-6 sm:p-8">
        <p className="eyebrow text-accent">{t.notice.eyebrow}</p>
        <h2
          id="entry-notice-title"
          className="text-ink mt-3 text-2xl font-semibold tracking-[-0.02em]"
        >
          {t.notice.title}
        </h2>

        <div id="entry-notice-body">
          <p className="text-ink-soft mt-3 text-sm leading-relaxed">
            {t.notice.lede}
          </p>

          <ul className="mt-5 flex flex-col gap-3">
            {t.notice.points.map((point) => (
              <li
                key={point}
                className="text-ink-soft flex gap-3 text-sm leading-relaxed"
              >
                <span aria-hidden className="bg-accent mt-2 size-1 shrink-0" />
                {point}
              </li>
            ))}
          </ul>

          <p className="border-line text-ink mt-6 border-l-2 pl-3 text-sm leading-relaxed">
            {t.notice.responsibility}
          </p>
        </div>

        <p className="text-muted mt-5 text-xs">
          {t.notice.readMore}{" "}
          <Link
            href="/terms"
            target="_blank"
            className="text-accent underline underline-offset-2"
          >
            {t.footer.terms}
          </Link>
          {" · "}
          <Link
            href="/rules"
            target="_blank"
            className="text-accent underline underline-offset-2"
          >
            {t.nav.rules}
          </Link>
        </p>

        <button
          type="button"
          ref={acceptRef}
          onClick={accept}
          className="bg-accent text-accent-ink hover:bg-flare mt-7 h-12 w-full touch-manipulation rounded text-[0.75rem] font-bold tracking-[0.14em] uppercase transition-colors"
        >
          {t.notice.accept}
        </button>
      </div>
    </dialog>
  );
}
