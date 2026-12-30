
'use strict';
(() => {
  // Only the home page receives an install affordance; no checkout or admin UI change.
  if (location.pathname !== '/') return;
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (isStandalone()) return;
  let pending = null;
  let control = null;
  window.addEventListener('beforeinstallprompt', ev => {
    ev.preventDefault();
    pending = ev;
  });
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.getRegistration('/').then(reg => {
      // Never replace another existing service worker.
      const sw = reg && (reg.active || reg.waiting || reg.installing);
      if (sw && new URL(sw.scriptURL).pathname !== '/lw-pwa-sw.js') return;
      return navigator.serviceWorker.register('/lw-pwa-sw.js', {scope:'/'});
    }).catch(() => {});
  }
  function mount() {
    if (isStandalone() || document.querySelector('[data-lw-install]')) return;
    const footer = document.querySelector('footer.foot .foot-links');
    if (!footer) return;
    control = document.createElement('button');
    control.type = 'button';
    control.className = 'lw-install-link';
    control.dataset.lwInstall = '';
    control.textContent = '앱 설치';
    control.style.cssText = 'font:inherit;font-size:13.5px;font-weight:600;min-height:40px;color:var(--ink,#273a26);background:transparent;border:0;padding:0;cursor:pointer;text-decoration:underline;text-underline-offset:3px;touch-action:manipulation';
    const note = document.createElement('span');
    note.hidden = true;
    note.setAttribute('role','status');
    note.style.cssText = 'flex:0 0 100%;max-width:100%;line-height:1.5;font-size:13px;color:var(--ink,#273a26);padding-bottom:6px';
    note.style.display = 'none';
    footer.append(control, note);
    function guide() {
      const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      note.textContent = ios ? 'Safari에서 공유 → 홈 화면에 추가를 눌러주세요.' : '브라우저 메뉴(⋮)에서 앱 설치 또는 홈 화면에 추가를 선택해주세요. Chrome을 권장합니다.';
      note.hidden = false;
      note.style.display = 'block';
    }
    control.addEventListener('click', async () => {
      if (!pending) { guide(); return; }
      const ev = pending; pending = null;
      try { await ev.prompt(); await ev.userChoice; } catch (_) { guide(); }
    });
    window.addEventListener('appinstalled', () => {control.remove();note.remove();});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',mount,{once:true}); else mount();
})();
