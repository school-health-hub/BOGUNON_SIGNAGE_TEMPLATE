'use strict';
(function () {
  const paths = {
    screen: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    library: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18m-14 4h10m-10 4h6"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    clipboard: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V2h6v2M9 11h6m-6 4h6"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/><circle cx="12" cy="12" r="7"/>',
    login: '<path d="M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5m-3-12 4 4-4 4m4-4H3"/>',
    logout: '<path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m3-12 4 4-4 4m-5-4h9"/>',
    arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
  };
  document.querySelectorAll('[data-icon]').forEach((element) => {
    element.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[element.dataset.icon] + '</svg>';
  });
  const titles = { home:'대시보드', content:'이미지 송출', devices:'장치 관리', settings:'설정', help:'도움말' };
  const title = document.getElementById('view-title');
  document.getElementById('today').textContent = new Intl.DateTimeFormat('ko-KR', {
    month:'long', day:'numeric', weekday:'long', timeZone:'Asia/Seoul',
  }).format(new Date());
  window.signageView = (view, focus = true) => {
    if (!Object.hasOwn(titles, view)) return;
    document.querySelectorAll('[data-panel]').forEach((panel) => { panel.hidden = panel.dataset.panel !== view; });
    document.querySelectorAll('[data-view]').forEach((control) => {
      if (control.dataset.view === view) control.setAttribute('aria-current','page');
      else control.removeAttribute('aria-current');
    });
    title.textContent = titles[view];
    if (focus) title.focus();
    document.dispatchEvent(new CustomEvent('signage-view', { detail: view }));
  };
  document.querySelectorAll('[data-view],[data-jump]').forEach((control) => {
    control.addEventListener('click', () => window.signageView(control.dataset.view || control.dataset.jump));
  });
}());
