import { HeroTitle } from "./HeroTitle";
import { t } from "@/lib/copy";

/** The catalogue's opening: the headline and one line under it, nothing else. */
export function CatalogueHero() {
  return (
    <section
      className="catalogue-hero gutter"
      aria-labelledby="catalogue-title"
    >
      <div className="catalogue-intro">
        <h1 id="catalogue-title" className="catalogue-heading">
          <HeroTitle lines={t.lots.heroTitle} />
        </h1>
        <p className="text-muted mt-6 max-w-md text-sm leading-7 md:text-base">
          {t.lots.heroLede}
        </p>
      </div>
    </section>
  );
}
