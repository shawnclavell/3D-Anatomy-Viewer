/* Accessibility fixes layered on the shared viewer, 2026-12-25. Loads after the other viewer scripts. */
(function () {
  'use strict';
  const viewer = document.getElementById('viewer');
  const stage = document.querySelector('.stage');
  const sidebar = document.querySelector('.sidebar');
  const title = document.getElementById('modelTitle');

  // Phone layouts move the sidebar, with the only h1, into a closed dialog. Keep a heading on the page.
  const heading = document.createElement('h1');
  heading.className = 'visually-hidden';
  stage.prepend(heading);
  function syncHeading() {
    heading.hidden = !sidebar.closest('dialog');
    if (heading.textContent !== title.textContent) heading.textContent = title.textContent;
  }
  new MutationObserver(syncHeading).observe(title, {childList: true, characterData: true, subtree: true});
  new MutationObserver(syncHeading).observe(document.querySelector('.app'), {attributes: true, attributeFilter: ['class']});
  syncHeading();

  // The authoring panel follows the h1 directly on phones, so its heading is level 2.
  document.querySelector('#authorPanel h3').setAttribute('aria-level', '2');

  // Put the platform return link in a landmark. mobile-study.js returns the link to its marker comment.
  const marker = Array.from(document.body.childNodes).find(node => node.nodeType === 8 && node.data === 'Platform return link home');
  if (marker) {
    const link = document.body.querySelector(':scope > a');
    const nav = document.createElement('nav');
    nav.className = 'platform-return';
    nav.setAttribute('aria-label', 'Anatomy platform');
    marker.before(nav);
    nav.append(marker);
    if (link) nav.append(link);
  }

  // When Go back runs out of steps it disables itself. On phones its usual focus target is in a closed dialog.
  document.addEventListener('click', event => {
    const undo = event.target.closest('[data-viewer-undo]');
    if (!undo) return;
    setTimeout(() => {
      const active = document.activeElement;
      if (active && active !== document.body && !active.disabled) return;
      const reset = Array.from(document.querySelectorAll('[data-model-reset]')).find(node => !node.disabled && node.getClientRects().length);
      (reset || viewer).focus({preventScroll: true});
    }, 0);
  });

  // Keep each visible pin label inside the model area. Labels touch their pin so the pointer can reach them.
  function place(pin) {
    const label = pin.querySelector('.hotspot__label');
    if (!label) return;
    label.style.setProperty('--label-x', '0px');
    label.style.setProperty('--label-y', '0px');
    const area = viewer.getBoundingClientRect(), p = pin.getBoundingClientRect(), l = label.getBoundingClientRect();
    const left = Math.max(area.left, 0) + 6, right = Math.min(area.right, document.documentElement.clientWidth) - 6;
    const top = Math.max(area.top, 0) + 6, bottom = Math.min(area.bottom, innerHeight) - 6;
    const clamp = (value, low, high) => Math.max(low, Math.min(value, Math.max(low, high)));
    let x = l.left, y = clamp(l.top, top, bottom - l.height);
    if (l.right > right) {
      if (p.left - l.width >= left) x = p.left - l.width;
      else {
        x = clamp(p.left + p.width / 2 - l.width / 2, left, right - l.width);
        y = p.bottom + l.height <= bottom ? p.bottom : clamp(p.top - l.height, top, bottom - l.height);
      }
    }
    label.style.setProperty('--label-x', (x - l.left) + 'px');
    label.style.setProperty('--label-y', (y - l.top) + 'px');
  }
  let queued = false;
  function queue() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      viewer.querySelectorAll('.hotspot:hover, .hotspot:focus-visible, .hotspot.is-focused, .hotspot.is-found').forEach(place);
    });
  }
  ['pointerover', 'focusin', 'camera-change'].forEach(type => viewer.addEventListener(type, queue));
  window.addEventListener('resize', queue);
  new MutationObserver(queue).observe(viewer, {attributes: true, attributeFilter: ['class'], subtree: true});
}());
