import type { Metadata } from "next";
import { Footer } from "@/components/site/Footer";
import { SiteHeader } from "@/components/site/SiteHeader";
import { Reveal } from "@/components/site/Reveal";
import { ROUNDS, TOTAL_ROUNDS } from "@/lib/auction";
import { bidClockLabel } from "@/lib/format";
import { t } from "@/lib/copy";

/* The lede is no longer printed on the page; it stays as the description
   search results and link previews show. */
export const metadata: Metadata = {
  title: t.rules.title,
  description: t.rules.lede,
};

export default function RulesPage() {
  return (
    <>
      <SiteHeader />

      <main id="main" className="gutter pt-28 pb-8 md:pt-36">
        <p className="eyebrow">{t.rules.eyebrow}</p>
        <h1
          className="display mt-5 text-[clamp(2.75rem,11vw,6rem)] text-ink"
        >
          {t.rules.title}
        </h1>

        {/* ── The numbers ───────────────────────────────────────────────── */}
        <Reveal
          as="section"
          className="mt-16 border-t border-line pt-10 md:mt-24"
          y={20}
        >
          <h2 className="text-xl font-medium tracking-[-0.02em] text-ink">
            Тойргийн хүснэгт
          </h2>

          <div className="mt-6 -mx-5 overflow-x-auto px-5 md:mx-0 md:px-0">
            <table className="w-full min-w-[20rem] border-collapse text-sm">
              <thead>
                <tr className="border-b border-line-strong">
                  <Th>{t.rules.table.round}</Th>
                  <Th>{t.rules.table.bidClock}</Th>
                  <Th>{t.rules.table.duration}</Th>
                </tr>
              </thead>
              <tbody>
                {ROUNDS.map((r) => {
                  const isLast = r.n === TOTAL_ROUNDS;
                  return (
                    <tr key={r.n} className="border-b border-line">
                      <Td accent={isLast}>{r.n}</Td>
                      <Td accent={isLast}>{bidClockLabel(r.bidClockSec)}</Td>
                      <Td>
                        {r.durationMin} {t.common.min}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-4 max-w-[60ch] text-xs text-muted">
            {t.rules.table.note}
          </p>
        </Reveal>

        {/* ── Prose rules ───────────────────────────────────────────────── */}
        <Reveal
          as="section"
          className="mt-16 grid gap-x-16 gap-y-10 border-t border-line pt-10 md:grid-cols-2"
          y={20}
        >
          <Rule title={t.rules.pointsTitle} body={t.rules.pointsBody} />
          <Rule title={t.rules.entryFeeTitle} body={t.rules.entryFeeBody} />
          <Rule title={t.rules.clocksEndTitle} body={t.rules.clocksEndBody} />
          <Rule title={t.rules.winnerTitle} body={t.rules.winnerBody} highlight />
        </Reveal>
      </main>

      <Footer />
    </>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th scope="col" className="eyebrow py-3 pr-4 text-left last:pr-0">
      {children}
    </th>
  );
}

function Td({
  children,
  accent = false,
}: {
  children: React.ReactNode;
  accent?: boolean;
}) {
  return (
    <td
      data-numerals
      className={`py-3.5 pr-4 font-medium whitespace-nowrap last:pr-0 ${
        accent ? "text-rust" : "text-ink-soft"
      }`}
    >
      {children}
    </td>
  );
}

function Rule({
  title,
  body,
  highlight = false,
}: {
  title: string;
  body: string;
  highlight?: boolean;
}) {
  return (
    <div className={highlight ? "border-l-2 border-flare pl-5" : ""}>
      <h3 className="text-base font-semibold tracking-[-0.01em] text-ink">
        {title}
      </h3>
      <p className="mt-2.5 text-sm leading-relaxed text-muted">{body}</p>
    </div>
  );
}
