"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { LiveDot } from "@/components/lot/LotCard";
import { BrandMark } from "./BrandMark";
import { NotificationBell, type BellItem } from "./NotificationBell";
import { t } from "@/lib/copy";
import { pts } from "@/lib/format";

/**
 * `desktop: false` keeps a link in the compact menu. Desktop navigation leaves
 * room for the notification bell, admin controls and the bidder's balance.
 */
const LINKS = [
  { href: "/lots", label: t.nav.lots, desktop: true },
  { href: "/rules", label: t.nav.rules, desktop: true },
  { href: "/about", label: t.nav.about, desktop: true },
  /* In the burger only — the pill is already full at three labels. */
  { href: "/contact", label: t.nav.contact, desktop: false },
] as const;

/**
 * `account` is read on the SERVER by whatever renders the header and passed
 * down — this component is a Client Component (it owns the burger menu and the
 * theme toggle), and a client cannot read a session cookie that is httpOnly.
 *
 * Optional, so the pages that have not been converted yet still compile and
 * simply render the signed-out header.
 */
export interface HeaderAccount {
  /**
   * The bidder's own name.
   *
   * The paddle used to be here, and it is the wrong thing for this spot. It is
   * an ANONYMISING label — "Т-341" is what the room shows other people so that
   * bidders are not identifiable to each other. Showing it back to its owner as
   * their account chip means the one place on the site that should say "this is
   * you" instead says a code they have to remember is theirs. The paddle still
   * belongs everywhere it did: the feed, the leader, the admin tables.
   */
  name: string;
  paddle: string;
  balancePts: number;
  isAdmin: boolean;
}

/** What the bell needs: the recent list, and how many of them are unread. */
export interface HeaderNotifications {
  items: BellItem[];
  unread: number;
}

export function Header({
  minimal = false,
  account = null,
  notifications = null,
}: {
  minimal?: boolean;
  account?: HeaderAccount | null;
  notifications?: HeaderNotifications | null;
}) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const pathname = usePathname();

  /*
   * Escape closes the menu. Registered only while it is open, so the site is not
   * carrying a keydown listener on every page for a menu nobody has touched.
   *
   * The listener sets state from an event callback, not from the effect body —
   * the effect only subscribes, which is what effects are for.
   */
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (minimal) {
    /*
     * Transparent: the room's own grain and ground read straight through, so
     * the bar stops looking like a separate slab pasted on top of the page.
     *
     * The backdrop blur stays. With nothing behind it at scroll-top it costs
     * nothing visually, but once the lot plate and the feed start passing
     * underneath it is the only thing keeping the wordmark and the live badge
     * legible — a genuinely transparent sticky bar becomes unreadable the moment
     * content scrolls into it. The bottom border goes too: on a transparent bar
     * it reads as a stray line floating over the artwork.
     */
    return (
      <header
        className="house-header bg-ground/90 sticky top-0 z-40 border-b backdrop-blur-md"
        style={{ viewTransitionName: "site-header" }}
      >
        <div className="gutter flex h-14 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            {/*
              Explicit way out of the room. The wordmark leads to the catalogue
              too, but a bidder deep in a live sale does not read a logo as
              "exit" — and on a phone there is no visible browser back button to
              fall back on.
            */}
            <Link
              href="/lots"
              aria-label={t.nav.back}
              className="border-line-strong/30 text-ink-soft hover:border-accent hover:text-accent flex h-8 shrink-0 items-center gap-1.5 rounded-full border pr-2.5 pl-2 transition-colors"
            >
              <ChevronLeft />
              <span className="eyebrow hidden text-[0.625rem] sm:inline">
                {t.nav.back}
              </span>
            </Link>

            <Link
              href="/lots"
              className="house-wordmark text-ink min-w-0 gap-2.5 font-sans text-xs font-bold tracking-[0.2em] uppercase"
            >
              <BrandMark height={26} eager />
              {/* `truncate` on the name, not the link: on the link it would
                  clip the mark's glow along with the overflowing text. */}
              <span className="truncate">{t.brand.name}</span>
            </Link>
          </div>

          <span className="eyebrow text-rust flex shrink-0 items-center gap-1.5 text-[0.625rem] font-semibold sm:text-[0.6875rem]">
            <LiveDot />
            {t.room.liveRoom}
          </span>
        </div>
      </header>
    );
  }

  return (
    <header
      className="fixed top-3 left-1/2 z-50 w-[calc(100%-2.5rem)] max-w-[73rem] -translate-x-1/2 sm:top-5 md:w-[calc(100%-5rem)]"
      style={{ viewTransitionName: "site-header" }}
    >
      <motion.div
        initial={false}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 300, damping: 25 }}
        /* `relative`: below `lg` the bell's panel is placed against this pill,
           so it spans the header's width as the burger menu does. */
        className="house-header relative flex h-16 items-center justify-between rounded-xl border px-4 backdrop-blur-xl sm:px-6"
      >
        <Link
          href="/lots"
          className="house-wordmark text-ink shrink-0 font-sans text-[0.9375rem] font-bold tracking-[0.14em] uppercase"
        >
          <BrandMark height={34} eager />
          <span>
            {t.brand.name}
            <span className="house-brand-caption">AUCTION HOUSE</span>
          </span>
        </Link>

        <nav className="flex items-center gap-2.5 sm:gap-5">
          {/* Full navigation needs desktop width when account controls appear. */}
          {LINKS.filter((l) => l.desktop).map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={pathname === l.href ? "page" : undefined}
              className="house-nav eyebrow text-ink-soft hover:text-accent aria-[current=page]:text-accent hidden text-[0.6875rem] font-medium transition-colors duration-200 lg:block"
            >
              {l.label}
            </Link>
          ))}

          <span aria-hidden className="bg-line/60 hidden h-3 w-px lg:block" />

          {notifications && (
            <NotificationBell
              items={notifications.items}
              unread={notifications.unread}
            />
          )}

          {/*
            Staff only, and the desktop counterpart of the entry already in the
            burger menu. An operator moves between the floor and the catalogue
            constantly — watching a lot behave, then going to close or reprice
            it — and until now the only way across on a desktop was to type the
            URL. Outlined rather than filled: it is a door, not the thing the
            page is for.
          */}
          {account?.isAdmin && (
            <Link href="/admin" className="hidden lg:block">
              <motion.span
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.96 }}
                className="eyebrow border-accent/45 text-accent hover:bg-accent hover:text-accent-ink inline-flex h-7.5 items-center rounded-full border px-3 text-[0.625rem] font-bold tracking-[0.14em] uppercase transition-colors"
              >
                {t.admin.title}
              </motion.span>
            </Link>
          )}

          {account ? (
            /* Signed in: who you are and what you can spend, linking to the
               profile. The balance is here because it is the number that
               decides whether a bidder can act, and hunting for it mid-sale is
               the wrong time to discover it is empty. */
            <Link href="/profile" className="hidden lg:block">
              <motion.span
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.96 }}
                data-numerals
                className="border-line-strong/30 text-ink-soft hover:border-accent hover:text-accent inline-flex h-7.5 items-center gap-2 rounded-full border px-3 text-[0.6875rem] font-medium transition-colors"
              >
                {/* `data-numerals` sits on the wrapper for the balance; the
                    name is prose and gets the normal face, so it is scoped off
                    here and back on for the figure. */}
                <span className="max-w-[9rem] truncate font-sans">
                  {account.name}
                </span>
                <span aria-hidden className="bg-line/60 h-3 w-px" />
                <span className="text-flare font-semibold">
                  {pts(account.balancePts)}
                </span>
              </motion.span>
            </Link>
          ) : (
            <Link href="/login" className="hidden lg:block">
              <motion.span
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.96 }}
                className="house-login eyebrow inline-flex h-10 items-center rounded-lg px-5 text-[0.625rem] font-bold tracking-[0.12em] uppercase transition-colors"
              >
                {t.nav.enter}
              </motion.span>
            </Link>
          )}

          {/* Compact navigation for phones and tablets. */}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls={menuId}
            aria-label={open ? t.nav.close : t.nav.menu}
            className="text-accent hover:bg-raise grid size-11 shrink-0 touch-manipulation place-items-center rounded transition-colors lg:hidden"
          >
            <Burger open={open} />
          </button>
        </nav>
      </motion.div>

      <AnimatePresence>
        {open && (
          <motion.div
            id={menuId}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className="house-header bg-surface/95 mt-2 overflow-hidden rounded-lg border p-2 backdrop-blur-xl lg:hidden"
          >
            {LINKS.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                aria-current={pathname === l.href ? "page" : undefined}
                /* Closing on tap rather than watching the pathname in an effect:
                   the tap IS the intent, and it avoids a cascading render. */
                onClick={() => setOpen(false)}
                className="house-nav text-ink-soft hover:bg-raise hover:text-accent aria-[current=page]:text-accent block rounded px-4 py-3 text-sm font-medium transition-colors"
              >
                {l.label}
              </Link>
            ))}

            {/*
              Login as a plain row, not a filled button — the CTA button was
              removed from this menu on purpose. Without it phones would have no
              route to sign in at all, since the header button is desktop-only.
            */}
            {account ? (
              <>
                {account.isAdmin && (
                  <Link
                    href="/admin"
                    onClick={() => setOpen(false)}
                    className="border-line/40 text-ink-soft hover:bg-raise hover:text-ink mt-1 block rounded-2xl border-t px-4 py-3 text-sm font-medium transition-colors"
                  >
                    {t.admin.title}
                  </Link>
                )}
                <Link
                  href="/wallet"
                  onClick={() => setOpen(false)}
                  className="text-ink-soft hover:bg-raise hover:text-ink block rounded-2xl px-4 py-3 text-sm font-medium transition-colors"
                >
                  {t.account.walletTitle}
                </Link>
                <Link
                  href="/profile"
                  onClick={() => setOpen(false)}
                  className="border-line/40 text-accent hover:bg-raise mt-1 flex items-center justify-between rounded-2xl border-t px-4 py-3 text-sm font-medium transition-colors"
                >
                  <span className="min-w-0 truncate">{account.name}</span>
                  <span data-numerals className="text-flare shrink-0">
                    {pts(account.balancePts)} {t.common.point}
                  </span>
                </Link>
              </>
            ) : (
              <Link
                href="/login"
                onClick={() => setOpen(false)}
                className="border-line/40 text-accent hover:bg-raise mt-1 block rounded-2xl border-t px-4 py-3 text-sm font-medium transition-colors"
              >
                {t.nav.enter}
              </Link>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

function ChevronLeft() {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden
      className="size-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9.5 3.5 5 8l4.5 4.5" />
    </svg>
  );
}

/** Two rules that cross into an ✕ — the state change is the affordance. */
function Burger({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    >
      <motion.path
        d={open ? "M4 4 L12 12" : "M2.5 5.5 L13.5 5.5"}
        initial={false}
        animate={open ? { d: "M4 4 L12 12" } : { d: "M2.5 5.5 L13.5 5.5" }}
        transition={{ duration: 0.2 }}
      />
      <motion.path
        d={open ? "M12 4 L4 12" : "M2.5 10.5 L13.5 10.5"}
        initial={false}
        animate={open ? { d: "M12 4 L4 12" } : { d: "M2.5 10.5 L13.5 10.5" }}
        transition={{ duration: 0.2 }}
      />
    </svg>
  );
}
