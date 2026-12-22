import type { Metadata } from "next";
import Link from "next/link";
import { AccountShell, Panel, Stat } from "@/components/account/AccountShell";
import {
  AuctionControls,
  ContactHandledButton,
  CreateLotForm,
  CreateUserForm,
  UserControls,
} from "@/components/admin/AdminForms";
import { AutoRefresh } from "@/components/admin/AutoRefresh";
import { UserSearch } from "@/components/admin/UserSearch";
import { OUTCOME_LABEL } from "@/components/admin/outcome";
import { contactMessages, lots, stats, users } from "@/lib/repo/admin";
import { settleDueAuctions } from "@/lib/ticker";
import { reconcileBalances } from "@/lib/repo/users";
import { requireAdmin } from "@/lib/session";
import { groupNumber, lotDate, pts } from "@/lib/format";
import { t } from "@/lib/copy";

export const metadata: Metadata = {
  title: t.admin.title,
  robots: { index: false, follow: false },
};

/*
 * One section at a time. The dashboard used to stack every table and form on
 * one page; the tab is in the URL, so a reload, a back button and a link sent
 * to another admin all land on the same one.
 */
const TABS = ["lots", "users", "messages"] as const;
type Tab = (typeof TABS)[number];

function tabOf(value: string | string[] | undefined): Tab {
  return TABS.find((tab) => tab === value) ?? "lots";
}

export default async function AdminPage(props: PageProps<"/admin">) {
  /*
   * The only gate. `src/lib/repo/admin.ts` checks nothing itself, so every path
   * into it starts here — and this uses notFound() rather than a 403, so
   * `/admin` does not confirm its own existence to anyone probing.
   */
  const admin = await requireAdmin();
  const params = await props.searchParams;
  const tab = tabOf(params.tab);
  const search = typeof params.q === "string" ? params.q.trim() : "";

  /*
   * Close whatever is due before reading. The public pages work out a lot's
   * state as they read it; this table reads the stored row, which only the
   * ticker moves — so a lot whose time is up could still say "Шууд" here.
   * Settling is idempotent and takes the same lock the ticker does.
   */
  await settleDueAuctions();

  const [figures, lotRows, userRows, inbox, drift] = await Promise.all([
    stats(),
    lots(),
    users(200, search),
    contactMessages(),
    /*
     * Run on every page load rather than on a schedule. It is a single
     * aggregate, and a drift between `balances` and `ledger_entries` means
     * money has appeared or vanished — the sooner someone sees it, the smaller
     * the window of bids placed against a wrong balance.
     */
    reconcileBalances(),
  ]);

  /* Counted here rather than queried: the rows are already in memory. */
  const unhandled = inbox.filter((m) => m.handledAt === null).length;

  return (
    <AccountShell
      eyebrow={admin.paddle}
      title={t.admin.title}
      lede={t.admin.lede}
      actions={
        /*
          A plain <a>, not a Link. The route sets Content-Disposition:
          attachment, so the browser must hand the response to its download
          machinery rather than to the router.
        */
        <a
          href="/admin/export"
          download
          title={t.admin.exportHint}
          className="eyebrow border-line text-ink hover:border-accent hover:text-accent inline-flex h-10 items-center border px-4 transition-colors"
        >
          {t.admin.exportButton}
        </a>
      }
    >
      {/*
        The ledger check is the only figure here that is an alarm rather than a
        metric: a disagreement is money appearing or vanishing. It is checked on
        every load and shown only when something is wrong, above everything.
      */}
      {drift.length > 0 && (
        <div
          role="alert"
          className="border-rust bg-rust/5 mt-8 border-l-2 py-3 pl-4"
        >
          <p className="text-rust text-sm font-medium">
            {t.admin.ledgerDriftWarning}
          </p>
          <ul
            data-numerals
            className="text-ink-soft mt-3 flex flex-col gap-1 text-sm"
          >
            {drift.map((row) => (
              <li key={row.user_id}>
                #{row.user_id}: {pts(row.cached)} ≠ {pts(row.actual)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-8 grid grid-cols-2 gap-x-6 gap-y-6 md:grid-cols-4">
        <Stat label={t.admin.statLive} value={figures.liveLots} accent />
        <Stat label={t.admin.statLots} value={figures.lots} />
        <Stat label={t.admin.statUsers} value={figures.users} />
        <Stat
          label={t.admin.statTopups}
          value={`${groupNumber(figures.topupMnt)}₮`}
        />
      </div>

      <nav
        aria-label={t.admin.title}
        className="border-line mt-12 flex gap-6 overflow-x-auto border-b"
      >
        <TabLink
          tab="lots"
          current={tab}
          label={t.admin.lots}
          count={lotRows.length}
        />
        <TabLink
          tab="users"
          current={tab}
          label={t.admin.users}
          count={figures.users}
        />
        <TabLink
          tab="messages"
          current={tab}
          label={t.admin.contactInbox}
          count={unhandled}
          alert={unhandled > 0}
        />
      </nav>

      {tab === "lots" && (
        <Panel heading={t.admin.lots} empty="—" isEmpty={false}>
          <AutoRefresh
            active={lotRows.some(
              (lot) => lot.outcome === "running" || lot.outcome === "review",
            )}
          />
          <div className="mb-5">
            <CreateLotForm />
          </div>
          {/*
          These two stay wide and scroll. The bidder-facing tables were made to
          fit a phone; this is an admin tool used at a desk, and dropping columns
          from it would cost an operator information they came here for.
        */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] border-collapse text-sm">
              <thead>
                <tr className="border-line border-y text-left">
                  <th className="eyebrow py-3 pr-4 font-normal">{t.lot.lot}</th>
                  <th className="eyebrow py-3 pr-4 font-normal">
                    {t.home.colStatus}
                  </th>
                  <th className="eyebrow py-3 pr-4 font-normal">
                    {t.lot.bidCount}
                  </th>
                  <th className="eyebrow py-3 pr-4 font-normal">
                    {t.lot.startsAt}
                  </th>
                  <th className="eyebrow py-3 font-normal">{t.admin.manage}</th>
                </tr>
              </thead>
              <tbody>
                {lotRows.map((lot) => (
                  <tr key={lot.lotId} className="border-line border-b">
                    <td className="py-3 pr-4">
                      {/* Into the lot's own page: its bidders, and its
                        decision — in advance, or when it is waiting. */}
                      <Link
                        href={`/admin/lots/${encodeURIComponent(lot.lotId)}`}
                        className="hover:text-accent transition-colors"
                      >
                        <span data-numerals className="text-muted">
                          {lot.code}
                        </span>{" "}
                        {lot.title}
                      </Link>
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={
                          lot.outcome === "running" ? "text-rust" : "text-muted"
                        }
                      >
                        {OUTCOME_LABEL[lot.outcome] ?? lot.outcome}
                      </span>
                      {lot.outcome === "running" && (
                        <span data-numerals className="text-muted ml-2 text-xs">
                          {t.room.round} {lot.round}
                        </span>
                      )}
                      {lot.outcome === "running" && lot.designatedPaddle && (
                        <span className="eyebrow text-flare ml-2 text-[0.625rem]">
                          {t.admin.designatedBadge}: {lot.designatedPaddle}
                        </span>
                      )}
                    </td>
                    <td data-numerals className="text-muted py-3 pr-4">
                      {lot.bidCount}
                    </td>
                    <td data-numerals className="text-muted py-3 pr-4">
                      {lotDate(lot.opensAt)}
                    </td>
                    <td className="py-3 align-top">
                      <AuctionControls
                        lotId={lot.lotId}
                        outcome={lot.outcome}
                        hasBids={lot.bidCount > 0}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {/* Never "empty": the form that opens an account lives inside it. */}
      {tab === "users" && (
        <Panel heading={t.admin.users} empty="—" isEmpty={false}>
          <div className="mb-5">
            <CreateUserForm />
          </div>
          <UserSearch initial={search} />
          {search && userRows.length === 0 && (
            <p className="text-muted mb-5 text-sm">
              {t.admin.userSearchEmpty(search)}
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] border-collapse text-sm">
              <thead>
                <tr className="border-line border-y text-left">
                  <th className="eyebrow py-3 pr-4 font-normal">
                    {t.account.paddle}
                  </th>
                  <th className="eyebrow py-3 pr-4 font-normal">
                    {t.auth.name}
                  </th>
                  <th className="eyebrow py-3 pr-4 font-normal">
                    {t.account.balance}
                  </th>
                  <th className="eyebrow py-3 pr-4 font-normal">
                    {t.account.bidsPlaced}
                  </th>
                  <th className="eyebrow py-3 pr-4 font-normal">
                    {t.home.colStatus}
                  </th>
                  <th className="eyebrow py-3 font-normal">{t.admin.manage}</th>
                </tr>
              </thead>
              <tbody>
                {userRows.map((user) => (
                  <tr key={user.id} className="border-line border-b">
                    <td data-numerals className="text-ink py-3 pr-4">
                      {user.paddle}
                    </td>
                    <td className="text-ink-soft py-3 pr-4">
                      {user.name}
                      {/*
                      The phone is deliberately not shown. Staff who need it can
                      query for it, and a bidder list that puts every number on
                      screen is one screenshot away from being a leaked contact
                      database.
                    */}
                    </td>
                    <td data-numerals className="text-ink py-3 pr-4">
                      {pts(user.balancePts)}
                    </td>
                    <td data-numerals className="text-muted py-3 pr-4">
                      {user.bidCount}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={
                          user.status !== "active"
                            ? "text-rust"
                            : user.verified
                              ? "text-olive"
                              : "text-flare"
                        }
                      >
                        {user.status !== "active"
                          ? user.status
                          : user.verified
                            ? "✓"
                            : "—"}
                      </span>
                      {user.role !== "bidder" && (
                        <span className="text-accent ml-2 text-xs">
                          {user.role}
                        </span>
                      )}
                    </td>
                    <td className="py-3 align-top">
                      <UserControls
                        userId={user.id}
                        status={user.status}
                        role={user.role}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {tab === "messages" && (
        <Panel
          heading={
            unhandled > 0
              ? `${t.admin.contactInbox} · ${t.admin.contactUnhandled(unhandled)}`
              : t.admin.contactInbox
          }
          empty={t.admin.contactEmpty}
          isEmpty={inbox.length === 0}
        >
          <ul className="flex flex-col gap-4">
            {inbox.map((msg) => (
              <li
                key={msg.id}
                className={`border p-4 ${
                  msg.handledAt ? "border-line opacity-60" : "border-flare/40"
                }`}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                  <p className="min-w-0">
                    <span className="text-ink">{msg.name}</span>
                    <span aria-hidden className="text-line-strong mx-2">
                      /
                    </span>
                    {/* Selectable and shown in full — replying to it is the point. */}
                    <span data-numerals className="text-accent select-all">
                      {msg.contact}
                    </span>
                  </p>
                  <p data-numerals className="text-faint text-xs">
                    {msg.topic} · {lotDate(msg.createdAt)}
                  </p>
                </div>

                {/* whitespace-pre-wrap: somebody's paragraphs are how they wrote them. */}
                <p className="text-ink-soft mt-3 text-sm leading-relaxed whitespace-pre-wrap">
                  {msg.message}
                </p>

                <div className="border-line mt-3 border-t pt-3">
                  {msg.handledAt ? (
                    <p data-numerals className="text-olive text-xs">
                      {t.admin.contactHandled} · {lotDate(msg.handledAt)}
                    </p>
                  ) : (
                    <ContactHandledButton id={msg.id} />
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </AccountShell>
  );
}

/**
 * One tab. A plain link: the page is rendered on the server per tab, so there
 * is no client state to keep in step with the URL.
 */
function TabLink({
  tab,
  current,
  label,
  count,
  alert = false,
}: {
  tab: Tab;
  current: Tab;
  label: string;
  count: number;
  alert?: boolean;
}) {
  const active = tab === current;
  return (
    <Link
      href={tab === "lots" ? "/admin" : `/admin?tab=${tab}`}
      aria-current={active ? "page" : undefined}
      scroll={false}
      className={`eyebrow -mb-px flex shrink-0 items-center gap-2 border-b-2 pb-3 transition-colors ${
        active
          ? "border-accent text-ink"
          : "text-muted hover:text-ink border-transparent"
      }`}
    >
      {label}
      <span
        data-numerals
        className={`rounded-full px-1.5 text-[0.625rem] ${
          alert ? "bg-flare/20 text-flare" : "bg-line/60 text-muted"
        }`}
      >
        {count}
      </span>
    </Link>
  );
}
