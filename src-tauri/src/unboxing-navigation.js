(() => {
  const origin = "https://music.yandex.ru";
  const message = "ym-recap-return-home";
  const isSlide = (url) => url.origin === origin && /^\/(?:apps\/)?slides\//.test(url.pathname);
  const isHome = (url) => url.origin === origin && ["/", "/home", "/home/"].includes(url.pathname);
  if (!isSlide(location)) return;

  // Convert iframe and same-document exits into navigations handled by the native overlay.
  let leaving = false;
  function leave(url) {
    if (leaving || !isHome(url)) return;
    leaving = true;
    if (window === window.top) location.replace(url.href);
    else window.top.postMessage(message, origin);
  }

  if (window === window.top) {
    window.addEventListener("message", (event) => {
      if (event.origin !== origin || event.data !== message) return;
      const fromSlides = [...document.querySelectorAll("iframe[src]")].some((frame) =>
        frame.contentWindow === event.source && isSlide(new URL(frame.src)));
      if (fromSlides) leave(new URL("/home", origin));
    });
  }

  window.navigation?.addEventListener("navigate", (event) => {
    if (window === window.top && !event.destination.sameDocument) return;
    const target = new URL(event.destination.url);
    if (!isHome(target) || !event.cancelable) return;
    event.preventDefault();
    queueMicrotask(() => leave(target));
  });
  window.navigation?.addEventListener("currententrychange", () => leave(location));
  window.addEventListener("popstate", () => leave(location));
})();
