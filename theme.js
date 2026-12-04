/* Thème clair / sombre. Chargé dans le <head> pour appliquer le choix avant l'affichage (pas de flash).
   Auto = suit le réglage de l'appareil. Le choix est gardé sur l'appareil (localStorage « theme »).
   Bouton : <button class="theme-btn" data-theme-toggle></button>, chaque clic passe Auto → Clair → Sombre. */
(function () {
  'use strict';
  const ORDER = ['auto', 'light', 'dark'];
  const LABEL = { auto: 'Thème auto, suit l’appareil', light: 'Thème clair', dark: 'Thème sombre' };
  const ICON = {
    auto: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>',
    light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    dark: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  };
  const get = () => { try { const v = localStorage.getItem('theme'); return ORDER.includes(v) ? v : 'auto'; } catch (e) { return 'auto'; } };
  function apply(mode) {
    const el = document.documentElement;
    if (mode === 'auto') el.removeAttribute('data-theme'); else el.setAttribute('data-theme', mode);
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
      b.innerHTML = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[mode]}</svg>`;
      b.title = `Thème|${LABEL[mode]}. Clique pour passer au suivant (auto, clair, sombre).`; b.setAttribute('aria-label', LABEL[mode]);
    });
  }
  apply(get());
  document.addEventListener('DOMContentLoaded', () => {
    apply(get());
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-theme-toggle]'); if (!b) return;
      const next = ORDER[(ORDER.indexOf(get()) + 1) % ORDER.length];
      try { localStorage.setItem('theme', next); } catch (err) { /* ignoré */ }
      apply(next);
    });
  });
  addEventListener('storage', (e) => { if (e.key === 'theme') apply(get()); }); // autres onglets du site
})();
