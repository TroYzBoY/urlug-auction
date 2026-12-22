import Link from "next/link";
import { ViewTransition } from "react";
import { Footer } from "@/components/site/Footer";
import { WatchButton } from "./WatchButton";
import { SiteHeader } from "@/components/site/SiteHeader";
import { LotGallery } from "./LotGallery";
import {
  bidClockLabel,
  byline,
  estimateText,
  lotDate,
  minutesLabel,
  pts,
} from "@/lib/format";
import { ROUNDS, TOTAL_ROUNDS, totalMinutes } from "@/lib/auction";
import { t } from "@/lib/copy";
import type { Lot } from "@/lib/types";

/**
 * A lot that is not live: either waiting for its session, or already through
 * the room. Same route as the live bidding screen — the room is the live
 * branch, this is the other two — so a bidder can bookmark one URL per lot and
 * it becomes the bidding screen when the session opens, then the result page
 * afterwards.
 */
/**
 * @param watching  null when signed out — the follow button is then hidden
 *                  rather than shown disabled, because a control that cannot
 *                  do anything is worse than one that is not there.
 */
export function LotPreview({
  lot,
  watching = null,
}: {
  lot: Lot;
  watching?: boolean | null;
}) {
  const isSold = lot.status === "sold";
  const rounds = lot.rounds ?? ROUNDS;
  const isUnsold = lot.status === "unsold";
  const isDone = isSold || isUnsold;

  return (
    <>
      <SiteHeader />

      <main id="main" className="gutter pt-28 pb-16 md:pt-32">
        <Link href="/lots" className="eyebrow transition-colors hover:text-ink">
          ← {t.home.allLots}
        </Link>

        <div className="mt-8 grid items-start gap-8 md:mt-12 md:grid-cols-2 md:gap-14">
          {/* Receives the morph from the catalogue card's plate. The gallery's
              main view is the element that morphs; the thumbnails are new. */}
          <ViewTransition name={`lot-${lot.id}`} share="morph" default="none">
            <LotGallery
              images={lot.images}
              category={lot.category}
              code={lot.code}
              title={lot.title}
            />
          </ViewTransition>

          <div>
            <p className="eyebrow">
              {lot.code}
              <span aria-hidden className="mx-2 text-line-strong">
                /
              </span>
              <span
                className={
                  isSold
                    ? "text-olive"
                    : isUnsold
                      ? "text-faint"
                      : undefined
                }
              >
                {isSold
                  ? t.lot.statusSold
                  : isUnsold
                    ? t.lot.statusUnsold
                    : t.home.upcoming}
              </span>
            </p>

            <h1 className="display mt-3 text-[clamp(2rem,7vw,3.5rem)] text-ink">
              {lot.title}
            </h1>
            {byline(lot) && (
              <p className="mt-2 text-sm text-muted">{byline(lot)}</p>
            )}

            {/* ── The headline fact, which differs by status ──────────────── */}
            <div className="mt-7 border-y border-line py-5">
              {isSold && lot.winnerName ? (
                <>
                  {/* The winner leads, whoever took it: nothing here says
                      how they came to. The count follows beneath. */}
                  <p className="eyebrow">{t.room.winner}</p>
                  <p className="display mt-2 text-[clamp(2rem,7vw,2.75rem)] leading-tight break-words text-olive">
                    {lot.winnerName}
                  </p>
                  <p data-numerals className="mt-2 text-sm text-muted">
                    {t.lot.totalPresses}: {pts(lot.hammerPts ?? 0)}{" "}
                    {t.room.timesUnit}
                  </p>
                </>
              ) : isSold ? (
                <>
                  <p className="eyebrow">{t.lot.totalPresses}</p>
                  <p
                    data-numerals
                    className="display mt-2 text-[clamp(2.25rem,8vw,3rem)] text-olive"
                  >
                    {pts(lot.hammerPts ?? 0)}
                    <span className="ml-2 align-baseline text-base font-normal tracking-normal text-muted">
                      {t.room.timesUnit}
                    </span>
                  </p>
                </>
              ) : isUnsold ? (
                <>
                  <p className="eyebrow">{t.lot.result}</p>
                  <p className="mt-2 text-2xl text-ink">
                    {t.lot.statusUnsold}
                  </p>
                  <p className="mt-2 text-xs text-muted">
                    Энэ лотод ялагч тодроогүй.
                  </p>
                </>
              ) : (
                <>
                  <p className="eyebrow">{t.lot.startsAt}</p>
                  <p data-numerals className="mt-2 text-2xl text-ink">
                    {lotDate(lot.startsAt)}
                  </p>
                  <p className="mt-2 text-xs text-muted">
                    {TOTAL_ROUNDS} тойрог · {minutesLabel(totalMinutes(rounds))}{" "}
                    · дарах хугацаа {bidClockLabel(rounds[0].bidClockSec)} →{" "}
                    {bidClockLabel(rounds[rounds.length - 1].bidClockSec)}
                  </p>
                </>
              )}
            </div>

            <dl className="mt-7 grid grid-cols-2 gap-x-6 gap-y-6">
              <Fact label={t.lot.pressCost}>
                <span data-numerals>
                  {pts(lot.pressCostPts)} {t.common.point}
                </span>
              </Fact>

              {/* Only the rounds that charge one; none set, nothing shown. */}
              {lot.entryFeesPts?.some((fee) => fee > 0) && (
                <Fact label={t.lot.entryFees}>
                  <span data-numerals className="flex flex-col gap-0.5">
                    {lot.entryFeesPts.map((fee, i) =>
                      fee > 0 ? (
                        <span key={i}>{t.lot.entryFeeLine(i + 1, fee)}</span>
                      ) : null,
                    )}
                  </span>
                </Fact>
              )}

              {/* A sold lot's count is already the headline above. */}
              {isDone ? (
                isUnsold && (
                  <Fact label={t.lot.bidCount}>
                    <span data-numerals>
                      {t.room.times(lot.bidCount ?? 0)}
                    </span>
                  </Fact>
                )
              ) : (
                estimateText(lot) && (
                  <Fact label={t.lot.estimate}>
                    <span data-numerals>
                      {estimateText(lot)} {t.common.point}
                    </span>
                  </Fact>
                )
              )}

              {isSold && lot.hammerRound && (
                <Fact label={t.lot.hammerRound}>
                  <span data-numerals>
                    {lot.hammerRound} / {TOTAL_ROUNDS} ·{" "}
                    {bidClockLabel(rounds[lot.hammerRound - 1].bidClockSec)}
                  </span>
                </Fact>
              )}

              <Fact label={t.lot.dimensions}>{lot.dimensions}</Fact>
              <Fact label={t.lot.condition}>{lot.condition}</Fact>
              <Fact label={t.lot.provenance} span>
                {lot.provenance}
              </Fact>
              <Fact label={t.lot.note} span>
                {lot.note}
              </Fact>
            </dl>

            {!isDone && (
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <Link
                  href="/rules"
                  className="flex h-13 items-center border border-line-strong px-6 text-[0.8125rem] font-bold tracking-[0.14em] text-ink uppercase transition-colors hover:border-accent hover:text-accent"
                >
                  {t.nav.rules}
                </Link>
                {watching !== null && (
                  <WatchButton lotId={lot.id} watching={watching} />
                )}
              </div>
            )}
          </div>
        </div>
      </main>

      <Footer />
    </>
  );
}

function Fact({
  label,
  children,
  span = false,
}: {
  label: string;
  children: React.ReactNode;
  span?: boolean;
}) {
  // Every field but the name is optional; one left out is left off.
  if (children === "" || children == null || children === false) return null;
  return (
    <div className={span ? "col-span-2" : ""}>
      <dt className="eyebrow">{label}</dt>
      <dd className="mt-1.5 text-sm leading-relaxed text-ink-soft">{children}</dd>
    </div>
  );
}
