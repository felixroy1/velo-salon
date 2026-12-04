/* Info-bulles lisibles : remplacent les bulles grises du navigateur.
   Tout élément avec title="Titre|Description" (ou juste title="Description") affiche une bulle au survol
   ou au focus clavier. Les title ajoutés ou changés plus tard (par le code) sont pris en compte. */
(function () {
  'use strict';
  if (!window.matchMedia || !matchMedia('(any-hover: hover)').matches) return; // tactile : pas de survol
  const ATTR = 'data-tip';
  const adopt = (el) => { const t = el.getAttribute('title'); if (t) { el.setAttribute(ATTR, t); el.removeAttribute('title'); if (el === cur) show(el, true); } };
  const scan = (root) => { if (root.nodeType !== 1) return; if (root.hasAttribute('title')) adopt(root); root.querySelectorAll('[title]').forEach(adopt); };

  const tip = document.createElement('div'); tip.className = 'tip'; tip.setAttribute('role', 'tooltip'); tip.hidden = true;
  let cur = null, timer = 0, lastHide = 0;

  function fill(text) {
    tip.textContent = '';
    text = text.replace(/ ([:;!?»])/g, '\u00a0$1').replace(/« /g, '«\u00a0'); // espaces insécables à la française
    const i = text.indexOf('|');
    if (i > 0) { const b = document.createElement('b'); b.textContent = text.slice(0, i); tip.appendChild(b); text = text.slice(i + 1); }
    text.split('\n').forEach((line) => { const s = document.createElement('span'); s.textContent = line; tip.appendChild(s); });
  }
  function place(el) {
    const r = el.getBoundingClientRect(), vw = innerWidth, vh = innerHeight, m = 10;
    tip.style.left = '0px'; tip.style.top = '0px';
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let below = r.bottom + 10 + h < vh - m || r.top - 10 - h < m;
    const top = below ? r.bottom + 10 : r.top - 10 - h;
    const cx = r.left + r.width / 2, left = Math.max(m, Math.min(vw - m - w, cx - w / 2));
    tip.style.left = Math.round(left) + 'px'; tip.style.top = Math.round(top) + 'px';
    tip.style.setProperty('--ax', Math.round(Math.max(14, Math.min(w - 14, cx - left))) + 'px');
    tip.classList.toggle('above', !below);
  }
  function show(el, now) {
    const text = el.getAttribute(ATTR); if (!text) return hide();
    cur = el; clearTimeout(timer);
    const go = () => {
      if (cur !== el || !el.isConnected) return;
      const host = el.closest('dialog[open]') || document.fullscreenElement || document.webkitFullscreenElement || document.body; // fenêtre ou plein écran : la bulle doit être dedans pour passer devant
      if (tip.parentNode !== host) host.appendChild(tip);
      fill(text); tip.hidden = false; place(el); tip.classList.add('on');
    };
    // délai court au premier survol, immédiat quand on passe d'un bouton à l'autre
    if (now || Date.now() - lastHide < 400 || !tip.hidden) go(); else timer = setTimeout(go, 280);
  }
  function hide() {
    clearTimeout(timer); if (!tip.hidden) lastHide = Date.now();
    cur = null; tip.classList.remove('on'); tip.hidden = true;
  }

  function init() {
    scan(document.body);
    new MutationObserver((ms) => ms.forEach((m) => {
      if (m.type === 'attributes') { if (m.target.hasAttribute('title')) adopt(m.target); }
      else m.addedNodes.forEach(scan);
    })).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] });
    // survol : suivi du pointeur (fonctionne aussi sur les boutons désactivés)
    document.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const t = e.target && e.target.closest ? e.target.closest('[' + ATTR + ']') : null;
      if (t === cur) return; if (t) show(t); else hide();
    }, { passive: true });
    document.addEventListener('pointerleave', hide);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('focusin', (e) => {
      const t = e.target.closest && e.target.closest('[' + ATTR + ']');
      if (t && t.matches(':focus-visible')) show(t, true);
    });
    document.addEventListener('focusout', hide);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
    addEventListener('scroll', hide, true); addEventListener('blur', hide);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
