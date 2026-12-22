import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountShell } from "@/components/account/AccountShell";
import { EditRow } from "@/components/account/EditRow";
import {
  EmailForm,
  NameForm,
  PasswordForm,
} from "@/components/account/ProfileSettings";
import { SignOutButton } from "@/components/account/SignOutButton";
import { accountSummary, wonLots } from "@/lib/repo/account";
import { forUser as settlementsForUser } from "@/lib/repo/settlements";
import { currentUser } from "@/lib/session";
import { lotDate, pts, ptsToMnt } from "@/lib/format";
import { t } from "@/lib/copy";

export const metadata: Metadata = {
  title: t.account.profileTitle,
  robots: { index: false, follow: false },
};

/**
 * The profile: two cards — who the bidder is, and what they can spend — and
 * below them one tab at a time: their details (each editable behind "Засах"),
 * the lots they won, and the password.
 *
 * The tab is in the URL, as on the admin desk, so a reload or a link lands on
 * the same one and the page needs no script to switch.
 */
const TABS = ["info", "won", "security"] as const;
type Tab = (typeof TABS)[number];

function tabOf(value: string | string[] | undefined): Tab {
  return TABS.find((tab) => tab === value) ?? "info";
}

export default async function ProfilePage(props: PageProps<"/profile">) {
  const user = await currentUser();
  /*
   * `redirect`, not a "please sign in" panel. The page has nothing to show a
   * signed-out visitor, and `?redirect=` brings them back here afterwards.
   */
  if (!user) redirect("/login?redirect=/profile");
  const tab = tabOf((await props.searchParams).tab);

  /*
   * Every query takes `user.id` from the session, never from the URL —
   * `/profile` shows this bidder and nothing else, and a user id read from a
   * route parameter would be an IDOR on the whole bidder list.
   */
  const [summary, won, settlements] = await Promise.all([
    accountSummary(user.id),
    wonLots(user.id),
    settlementsForUser(user.id),
  ]);
  const settlementOf = new Map(settlements.map((s) => [s.lotId, s]));

  const fullName = [user.familyName, user.name].filter(Boolean).join(" ");

  return (
    <AccountShell
      eyebrow={user.paddle}
      title={t.account.profileTitle}
      lede={t.account.profileLede}
      actions={<SignOutButton />}
    >
      <div className="mt-10 grid gap-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {/* ── Who they are ─────────────────────────────────────────────── */}
        <section className="border-line bg-surface flex items-center gap-5 border p-5 md:p-6">
          <div
            aria-hidden
            className="border-accent/50 bg-accent/10 text-accent flex size-16 shrink-0 items-center justify-center rounded-full border text-xl font-semibold tracking-wide md:size-20 md:text-2xl"
          >
            {initialsOf(user.name, user.familyName)}
          </div>
          <div className="min-w-0">
            <h2 className="text-ink truncate text-xl font-medium tracking-[-0.02em] md:text-2xl">
              {fullName}
            </h2>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span data-numerals className="text-ink-soft">
                {user.paddle}
              </span>
              <span className={user.phoneVerified ? "text-olive" : "text-rust"}>
                {user.phoneVerified
                  ? `✓ ${t.account.verified}`
                  : t.account.unverified}
              </span>
            </p>
            <p data-numerals className="text-muted mt-2 text-xs">
              {t.account.summary(
                summary.lotsEntered,
                summary.lotsWon,
                summary.bidCount,
              )}
            </p>
          </div>
        </section>

        {/* ── What they can spend ──────────────────────────────────────── */}
        <section className="border-line bg-surface flex flex-col justify-between gap-4 border p-5 md:p-6">
          <div>
            <p className="eyebrow">{t.account.balance}</p>
            <p
              data-numerals
              className="text-flare mt-2 text-3xl font-medium tracking-[-0.02em] md:text-4xl"
            >
              {pts(summary.balancePts)}{" "}
              <span className="text-muted text-base font-normal">
                {t.common.point}
              </span>
            </p>
            <p data-numerals className="text-muted mt-1 text-xs">
              {ptsToMnt(summary.balancePts)}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/wallet"
              className="bg-signal text-ground hover:bg-flare inline-flex h-10 items-center rounded-lg px-5 text-sm font-semibold transition-colors"
            >
              {t.account.topupCta}
            </Link>
            <Link
              href="/wallet"
              className="eyebrow border-line text-ink hover:border-accent hover:text-accent inline-flex h-10 items-center border px-4 transition-colors"
            >
              {t.account.walletTitle}
            </Link>
          </div>
        </section>
      </div>

      {/* Three equal columns on a phone, where the letter-spaced labels would
          not fit in one row; a plain row of tabs from `sm` up. */}
      <nav
        aria-label={t.account.profileTitle}
        className="border-line mt-12 grid grid-cols-3 gap-3 border-b sm:flex sm:gap-6"
      >
        <TabLink tab="info" current={tab} label={t.account.tabInfo} />
        <TabLink
          tab="won"
          current={tab}
          label={t.account.tabWon}
          count={won.length}
        />
        <TabLink tab="security" current={tab} label={t.account.tabSecurity} />
      </nav>

      {tab === "info" && (
        <section className="mt-2">
          <EditRow label={t.account.name} value={fullName}>
            <NameForm name={user.name} familyName={user.familyName} />
          </EditRow>
          <EditRow label={t.account.phone} value={user.phone} />
          {/* Flagged when missing: without it a forgotten password can only
              come back by SMS. */}
          <EditRow
            label={t.account.email}
            value={user.email ?? t.account.emailNone}
            valueClassName={user.email ? "text-ink" : "text-rust"}
            editLabel={user.email ? t.account.edit : t.account.add}
          >
            <EmailForm email={user.email} />
          </EditRow>
          <EditRow label={t.account.paddle} value={user.paddle} />
        </section>
      )}

      {tab === "won" &&
        (won.length === 0 ? (
          <p className="text-muted mt-8 text-sm">{t.account.wonLotsEmpty}</p>
        ) : (
          <section className="mt-2">
            <ul>
              {won.map((lot) => {
                const settlement = settlementOf.get(lot.lotId);
                return (
                  <li key={lot.lotId} className="border-line border-b">
                    <Link
                      href={`/auction/${encodeURIComponent(lot.lotId)}`}
                      className="group flex items-center gap-4 py-4"
                    >
                      <div className="bg-surface border-line size-16 shrink-0 overflow-hidden border">
                        {lot.image && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={lot.image}
                            alt=""
                            className="size-full object-cover"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <span data-numerals className="eyebrow text-muted">
                          {lot.code}
                        </span>
                        <span className="text-ink group-hover:text-accent mt-1 block truncate text-base font-medium transition-colors">
                          {lot.title}
                        </span>
                        {lot.settledAt && (
                          <span
                            data-numerals
                            className="text-muted mt-1 block text-xs"
                          >
                            {t.account.wonOn}: {lotDate(lot.settledAt)}
                          </span>
                        )}
                      </div>
                      <div
                        data-numerals
                        className="shrink-0 text-right text-xs"
                      >
                        {settlement && (
                          <span
                            className={`block ${
                              settlement.status === "due" && settlement.overdue
                                ? "text-rust"
                                : settlement.status === "due"
                                  ? "text-flare"
                                  : "text-olive"
                            }`}
                          >
                            {settlement.status === "due" && settlement.overdue
                              ? t.account.overdue
                              : t.account.settlementStatus[settlement.status]}
                          </span>
                        )}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <p className="text-muted mt-4 text-sm">{t.account.winnerAction}</p>
          </section>
        ))}

      {tab === "security" && (
        <section className="mt-8 max-w-xl">
          <PasswordForm />
        </section>
      )}
    </AccountShell>
  );
}

/** Two letters for the avatar: овог and нэр, or the name's first two. */
function initialsOf(name: string, familyName: string | null): string {
  const first = familyName?.trim()[0] ?? "";
  const second = name.trim()[0] ?? "";
  const pair = first ? first + second : name.trim().slice(0, 2);
  return pair.toUpperCase() || "?";
}

function TabLink({
  tab,
  current,
  label,
  count,
}: {
  tab: Tab;
  current: Tab;
  label: string;
  count?: number;
}) {
  const active = tab === current;
  return (
    <Link
      href={tab === "info" ? "/profile" : `/profile?tab=${tab}`}
      aria-current={active ? "page" : undefined}
      className={`eyebrow -mb-px flex items-end justify-center gap-2 border-b-2 pb-3 text-center leading-snug transition-colors sm:shrink-0 sm:items-center sm:justify-start sm:text-left ${
        active
          ? "border-accent text-ink"
          : "text-muted hover:text-ink border-transparent"
      }`}
    >
      {label}
      {count !== undefined && count > 0 && (
        <span
          data-numerals
          className="bg-line text-ink-soft rounded-full px-1.5 py-0.5 text-[0.625rem]"
        >
          {count}
        </span>
      )}
    </Link>
  );
}
