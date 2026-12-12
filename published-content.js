/*
 * KWEIDER Private Events — public editorial content bridge.
 * Loads owner-approved editorial content directly from Cloudflare D1 after Save & Publish.
 * Does NOT replace checkout, availability, prices, tier rules or event-request APIs.
 * A failed request leaves the proven GitHub Pages customer journey untouched.
 */
(() => {
  "use strict";
  const FEED = "https://kweider-private-events-staging.abdokweider1.workers.dev/api/public-catalog";
  const VALID_CATEGORY_IDS = new Set([
    "venue-only", "breakfast", "lunch", "dinner", "sweets-coffee",
    "wedding", "special-events", "corporate-cultural"
  ]);
  function safeUrl(raw) {
    if (typeof raw !== "string" || !raw || raw.length > 2000) return "";
    try {
      const url = new URL(raw);
      if (url.protocol !== "https:" || url.username || url.password) return "";
      const trusted = url.hostname === "bookings.kweidersweets.co.uk" ||
        url.hostname === "kweidersweets.co.uk" ||
        url.hostname === "menu.kweidersweets.co.uk" ||
        url.hostname === "kweider-private-events-staging.abdokweider1.workers.dev";
      return trusted ? url.href : "";
    } catch (_) { return ""; }
  }
  function setText(node, value) {
    if (node && typeof value === "string" && value.length < 15000) node.textContent = value;
  }
  function loadContent(catalog) {
    const content = catalog.content;
    if (!content || !Array.isArray(catalog.categories)) return false;
    const categories = catalog.categories.filter(c => c && VALID_CATEGORY_IDS.has(c.id));
    if (!categories.length || !categories.some(c => c.active === true)) return false;

    const hero = document.querySelector(".hero-copy");
    setText(hero && hero.querySelector("h1"), content.title);
    setText(hero && hero.querySelector(".lead"), content.intro);
    setText(hero && hero.querySelector(".ar-line"), content.introAr);

    const heroImage = safeUrl(content.heroImage);
    const visual = document.querySelector(".hero-image");
    if (visual && heroImage) {
      visual.style.backgroundImage = "url(" + JSON.stringify(heroImage) + ")";
    }
    const videoUrl = safeUrl(content.video);
    const video = document.querySelector(".film-frame video");
    if (video && heroImage) video.poster = heroImage;
    if (video && videoUrl) {
      const source = video.querySelector("source");
      if (source && source.src !== videoUrl) {
        source.src = videoUrl;
        video.load();
      }
    }

    const tableLink = safeUrl(content.tableUrl);
    const tableAnchor = document.querySelector("#tableBookingNotice a");
    if (tableLink && tableAnchor) tableAnchor.href = tableLink;

    const byId = new Map(categories.map(c => [c.id, c]));
    let visible = 0;
    for (const card of document.querySelectorAll("#packageGrid .package-card[data-package]")) {
      const cat = byId.get(card.dataset.package);
      if (!cat) continue; // Existing legacy choices remain available if new data is incomplete.
      const enabled = cat.active === true;
      card.hidden = !enabled;
      card.style.display = enabled ? "" : "none";
      card.disabled = !enabled;
      if (enabled) visible++;
      setText(card.querySelector("strong"), cat.name);
      setText(card.querySelector("small"), cat.ar);
      setText(card.querySelector("p"), cat.description);
      const imageUrl = safeUrl(cat.image);
      const image = card.querySelector("img");
      if (image && imageUrl) image.src = imageUrl;
    }
    const count = document.querySelector(".facts-grid article:nth-child(3) strong");
    if (count && visible) count.textContent = String(visible);
    if (typeof content.title === "string" && content.title.trim()) {
      document.title = content.title.trim() + " | Kweider Private Events";
    }
    return true;
  }

  async function connectPublishedContent() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const response = await fetch(FEED, {
        method: "GET", mode: "cors", cache: "no-store",
        headers: { "Accept": "application/json" }, signal: controller.signal
      });
      if (!response.ok) throw new Error("CATALOG_HTTP_" + response.status);
      const data = await response.json();
      if (!/^[a-f0-9]{64}$/i.test(data?.version || "") ||
          data?.menuVerified !== true || data?.reviewCount !== 0 ||
          !data.catalog || typeof data.catalog !== "object") {
        throw new Error("CATALOG_NOT_READY");
      }
      if (loadContent(data.catalog)) {
        // Public identifier only. Never store customer or administrator data here.
        window.KWEIDER_PUBLISHED_CONTENT_VERSION = data.version;
      }
    } catch (error) {
      // Fail open to the existing working booking/enquiry page; no customer data is touched.
      console.warn("KWEIDER editorial content bridge: retained original page", error?.message || "unavailable");
    } finally {
      clearTimeout(timer);
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", connectPublishedContent, { once: true });
  } else {
    void connectPublishedContent();
  }
})();
