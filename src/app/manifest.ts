import type { MetadataRoute } from "next";
import { t } from "@/lib/copy";

/**
 * Enough for a bidder to add the site to a phone home screen and have it open
 * without browser chrome — which matters here more than on most sites, because
 * round 6's bid clock is five seconds and the address bar is 60px of the
 * viewport that the bid panel could be using.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${t.brand.name} — ${t.brand.tagline}`,
    short_name: t.brand.name,
    description: t.home.lede,
    // The catalogue, not the cinematic landing: someone who pinned the site
    // wants the lots, not the title sequence, every time.
    start_url: "/lots",
    display: "standalone",
    background_color: "#080b16",
    theme_color: "#080b16",
    lang: "mn",
    /* Cut from the logo on the white it was drawn on — a launcher puts these
       on wallpapers of any colour. The maskable one keeps the mark inside the
       circle Android may crop it to. */
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/brand/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
