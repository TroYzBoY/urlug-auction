import { HeroTitle } from "./HeroTitle";
import { t } from "@/lib/copy";

/** The catalogue's opening: the headline, nothing else. */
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
      </div>
    </section>
  );
}
