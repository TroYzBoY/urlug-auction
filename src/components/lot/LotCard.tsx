import Link from "next/link";
import { ViewTransition } from "react";
import { LotPlate } from "./LotPlate";
import { BidClockBar, LiveParticipants } from "./CardLive";
import { t } from "@/lib/copy";
import { byline, lotDate, lotTime } from "@/lib/format";
import { coverOf, type Lot, type LotStatus } from "@/lib/types";

export function LiveDot() {
  return (
    <span aria-hidden className="relative grid size-2 place-items-center">
      <span className="bg-rust animate-ring-out absolute size-2 rounded-full" />
      <span className="bg-rust size-2 rounded-full" />
    </span>
  );
}

const STATUS: Record<LotStatus, { label: string; tone: string }> = {
  live: { label: t.room.live, tone: "text-rust font-semibold" },
  upcoming: { label: t.home.upcoming, tone: "text-ink-soft" },
  /* Closed, but with no result yet — the house has still to name a winner. */
  sold: { label: t.lot.statusSold, tone: "text-olive font-medium" },
  unsold: { label: t.lot.statusUnsold, tone: "text-faint" },
};

export function LotCard({
  lot,
  participants = 0,
}: {
  lot: Lot;
  /** A live lot's head count as the page was rendered; the poll takes over
      from there. */
  participants?: number;
}) {
  const isLive = lot.status === "live";
  const isUpcoming = lot.status === "upcoming";
  const status = STATUS[lot.status];
  const winner = lot.status === "sold" ? (lot.winnerName ?? null) : null;

  /*
   * The card holds still under the mouse: no lean and no zoom, so the grid
   * reads as a grid. The title's colour change is the affordance that says the
   * whole card is a link.
   */
  return (
    <article className="auction-card relative">
      <Link
        href={`/auction/${lot.id}`}
        className="group block text-left focus-visible:outline-offset-4"
      >
        <div className="auction-card-image bg-surface relative overflow-hidden">
          <ViewTransition name={`lot-${lot.id}`} share="morph" default="none">
            <LotPlate
              category={lot.category}
              code={lot.code}
              image={coverOf(lot)?.url}
              alt={coverOf(lot)?.alt ?? lot.title}
              ratio="aspect-[4/3]"
            />
          </ViewTransition>
          {isLive && <BidClockBar lotId={lot.id} rounds={lot.rounds} />}

          {/* Tighter type and tracking at two-up. "Хүлээгдэж байна" is 15
              characters, and at the eyebrow's full 0.18em tracking it stretched
              across most of a 169px card. At 8px/0.08em it sits at ~105px —
              still legible, no longer competing with the photograph. */}
          <div
            data-live={isLive}
            className="auction-status bg-ground/95 absolute top-2 right-2 flex items-center gap-1 border px-1.5 py-1.5 backdrop-blur-sm sm:top-2.5 sm:right-2.5 sm:gap-1.5 sm:px-2"
          >
            {isLive && <LiveDot />}
            <span
              className={`eyebrow text-[0.5rem] tracking-[0.08em] sm:text-[0.625rem] sm:tracking-[0.18em] ${status.tone}`}
            >
              {status.label}
            </span>
          </div>
        </div>

        <div className="auction-card-details">
          <p className="lot-code">{lot.code}</p>
          <h3 className="text-ink group-hover:text-accent mt-3 min-h-10 font-sans text-sm leading-5 font-semibold tracking-[-0.02em] transition-colors duration-300 sm:text-base">
            {lot.title}
          </h3>
          {/* Kept when empty, so cards with and without one line up. */}
          <p className="text-muted mt-1 min-h-4 text-xs">{byline(lot)}</p>

          {/*
            What a press costs is not on the card — a bidder learns it inside
            the lot. The card says when the lot starts (a finished one, the
            date it ran as well), and a live one how many are in it.

            Stacked at two-up, where a ~170px card cannot hold two figures on
            one line, then side by side once there is room.
          */}
          <dl className="border-line/30 mt-3.5 flex flex-col gap-2 border-t pt-2.5 sm:flex-row sm:items-end sm:justify-between sm:gap-3">
            {isLive && (
              <div>
                <dt className="eyebrow text-rust flex items-center gap-1.5">
                  <LiveDot />
                  {t.lots.cardLive}
                </dt>
                <dd
                  data-numerals
                  className="text-signal mt-1 text-xs font-semibold"
                >
                  <LiveParticipants lotId={lot.id} initial={participants} />
                  <span className="text-muted ml-1 text-xs font-normal">
                    {t.lots.participantsUnit}
                  </span>
                </dd>
              </div>
            )}
            {winner && (
              <div className="min-w-0">
                <dt className="eyebrow text-olive">{t.room.winner}</dt>
                <dd className="text-ink mt-1 truncate text-xs font-semibold">
                  {winner}
                </dd>
              </div>
            )}
            <div className={isLive || winner ? "sm:text-right" : undefined}>
              <dt className="eyebrow">
                {isUpcoming ? t.lot.startsAt : t.lots.startedAt}
              </dt>
              <dd
                data-numerals
                className="text-ink-soft mt-1 text-xs font-medium"
              >
                <time dateTime={lot.startsAt}>
                  {isUpcoming || isLive
                    ? lotTime(lot.startsAt)
                    : lotDate(lot.startsAt)}
                </time>
              </dd>
            </div>
          </dl>
        </div>
      </Link>
    </article>
  );
}
