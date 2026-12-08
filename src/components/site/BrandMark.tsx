import Image from "next/image";
import logo from "@/assets/logo-mark.png";

/**
 * The house's mark: the crimson diamond, trimmed from the client's
 * `LOGO PROFIT.png` and given a transparent ground (src/assets/logo-mark.png).
 * The tab icon, the home-screen icons and the share card are cut from the same
 * file, so there is one logo, not several drawings of it.
 *
 * Sized by `height` in CSS pixels; the width follows the artwork's proportions.
 * Passing the rendered size, rather than letting `next/image` use the file's
 * 640px, is what keeps the srcset at 1x/2x of a 32px mark instead of a 640px
 * download for every header.
 *
 * Decorative by default. Everywhere it sits, the house name is printed beside
 * it, and an `alt` would have a screen reader announce the name twice. Pass
 * `alt` only where the mark stands alone.
 */
export function BrandMark({
  height,
  alt = "",
  eager = false,
  className = "",
}: {
  height: number;
  alt?: string;
  /** Above the fold on first paint: the header. Everything else stays lazy. */
  eager?: boolean;
  className?: string;
}) {
  return (
    <Image
      src={logo}
      alt={alt}
      height={height}
      width={Math.round((height * logo.width) / logo.height)}
      loading={eager ? "eager" : "lazy"}
      className={`house-mark ${className}`}
    />
  );
}
