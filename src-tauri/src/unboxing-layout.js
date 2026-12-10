(() => {
  if (location.origin !== "https://music.yandex.ru" || !location.pathname.startsWith("/apps/slides/")) return;

  // The official portrait iframe reserves 120px per side and 169px above the card for desktop.
  const style = document.createElement("style");
  style.textContent = [
    '[class*="_root_desktop_"] :is([class*="_viewport_"], [class*="_storiesArea_"]) {',
    "  inset: 58px 62px 12px !important;",
    "  margin-inline: 0 !important;",
    "}",
    '[class*="_header_us4k9_"] { top: 8px !important; }',
  ].join("\n");
  if (document.head) document.head.append(style);
  else document.addEventListener("DOMContentLoaded", () => document.head.append(style), { once: true });
})();
