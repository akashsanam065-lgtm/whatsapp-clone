// Runs before first paint so the page never flashes the wrong theme.
(function () {
  let saved = null;
  try { saved = localStorage.getItem('lc-theme'); } catch { /* storage blocked */ }
  const dark = saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
