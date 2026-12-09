(function () {
  try {
    var hint = window.localStorage.getItem('nen.themeHint');
    if (hint !== 'light' && hint !== 'dark') return;
    document.documentElement.setAttribute('data-theme', hint);
    var color = hint === 'dark' ? '#101011' : '#F9FAFB';
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) {
      metas[i].setAttribute('content', color);
    }
  } catch (_e) {
    // Private mode or blocked storage: leave OS prefers-color-scheme in place.
  }
})();
