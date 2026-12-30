/* Landmark search, 2026-12-24.
   Structure search only lists whole model parts. This adds the pinned landmarks of this model,
   pinned landmarks in other models, and matching readable study references. */
(function () {
  'use strict';
  const search = document.getElementById('boneSearch');
  const list = document.getElementById('boneList');
  const viewer = document.getElementById('viewer');
  if (!search || !list || !viewer || document.getElementById('landmarkResults')) return;
  const params = new URLSearchParams(location.search);
  const model = params.get('model') || 'skeleton';
  const LIMIT = 12;
  let index = null;
  let pending = null;

  const box = document.createElement('section');
  box.id = 'landmarkResults';
  box.className = 'landmark-results';
  box.setAttribute('aria-labelledby', 'landmarkResultsTitle');
  box.hidden = true;
  const title = document.createElement('h3');
  title.id = 'landmarkResultsTitle';
  title.textContent = 'Landmarks and study references';
  const status = document.createElement('p');
  status.className = 'visually-hidden';
  status.setAttribute('role', 'status');
  const items = document.createElement('ul');
  box.append(title, items);
  list.after(status, box);

  function pinFor(id) {
    return Array.from(viewer.querySelectorAll('.hotspot')).find(pin => pin.dataset.hotspotId === id);
  }

  function modelUnavailable() {
    if (list.dataset.indexState !== 'unavailable') return false;
    pending = null;
    status.classList.remove('visually-hidden');
    status.textContent = 'The model could not load. Reload the page to try again.';
    return true;
  }

  new MutationObserver(() => {
    if (pending) modelUnavailable();
  }).observe(list, {attributes: true, attributeFilter: ['data-index-state']});

  viewer.addEventListener('load', () => {
    if (pending) setTimeout(() => {
      if (pending) showLandmark(pending);
    }, 300);
  });

  /* Face the landmark along its surface normal so the bone does not hide it. */
  function showLandmark(id) {
    if (modelUnavailable()) return;
    if (!viewer.loaded) {
      status.textContent = 'The model is still loading. The landmark will open when it is ready.';
      // Only the latest request opens once the model has loaded.
      pending = id;
      return;
    }
    pending = null;
    const pin = pinFor(id);
    if (!pin) return;
    const dialog = list.closest('dialog');
    if (dialog && dialog.open) dialog.close();
    pin.click();
    const n = (pin.dataset.normal || '').split(' ').map(Number);
    if (n.length === 3 && n.every(Number.isFinite) && Math.hypot(...n) > 0.01) {
      const theta = Math.atan2(n[0], n[2]);
      const phi = Math.min(2.6, Math.max(0.5, Math.acos(n[1] / Math.hypot(...n))));
      viewer.cameraOrbit = theta + 'rad ' + phi + 'rad 0.6m';
    }
    clearFound();
    pin.classList.add('is-found');
    status.textContent = 'Showing ' + pin.getAttribute('aria-label').replace(/\.$/, '') + '. Reset returns to the full model.';
    // Crowded or turned-away pins cannot take focus until the camera settles.
    setTimeout(() => { if (pin.classList.contains('is-found')) pin.focus({preventScroll: true}); }, 1200);
  }

  function clearFound() {
    viewer.querySelectorAll('.hotspot.is-found').forEach(pin => pin.classList.remove('is-found'));
  }
  viewer.addEventListener('click', event => {
    const pin = event.target.closest('.hotspot');
    if (pin && !pin.classList.contains('is-found')) clearFound();
  });
  /* Reset and Go back return to another view, so the chosen landmark's label must not stay open. */
  function closeLandmark(actionButton) {
    if (viewer.inert) return; // Frozen for markup: these controls act on the drawing.
    // The pin may hide again as crowded, so hand its keyboard focus to the model.
    if (document.activeElement && document.activeElement.matches('.hotspot.is-found')) viewer.focus({preventScroll: true});
    viewer.querySelectorAll('.hotspot.is-found').forEach(pin => pin.classList.add('is-label-dismissed'));
    clearFound();
    // Refresh results after the existing button handler clears or restores the query.
    if (actionButton) actionButton.addEventListener('click', update, {once: true});
    else update();
  }
  document.getElementById('resetBtn').addEventListener('click', () => closeLandmark());
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-model-reset], [data-viewer-undo]');
    if (button && !button.disabled) closeLandmark(button);
  }, true);
  document.addEventListener('keydown', event => {
    const undo = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'z';
    if (undo && !event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) closeLandmark();
  });

  function row(node, note) {
    const li = document.createElement('li');
    li.append(node);
    if (note) {
      const small = document.createElement('span');
      small.className = 'landmark-results__note';
      small.textContent = note;
      li.append(small);
    }
    return li;
  }

  function link(href, text) {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = text;
    return a;
  }

  function update() {
    const query = search.value.trim();
    items.textContent = '';
    status.classList.add('visually-hidden');
    status.textContent = '';
    const matches = window.matchesAnatomyStructureQuery;
    if (query.length < 2 || !index || !matches || search.disabled) {
      box.hidden = true;
      return;
    }
    const rows = [];
    // Bone landmarks come before muscle attachments that share a name, such as the deltoid tuberosity.
    const pins = index.pins.filter(pin => matches(pin.label, query))
      .sort((a, b) => (b.kind === 'Bone landmark') - (a.kind === 'Bone landmark'));
    pins.filter(pin => pin.model === model).forEach(pin => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = pin.label;
      button.addEventListener('click', () => showLandmark(pin.id));
      rows.push(row(button, pin.kind + ' on this model'));
    });
    index.references.filter(card => matches(card.title, query)).forEach(card => {
      rows.push(row(link('../study-references.html#' + encodeURIComponent(card.id), card.title), 'Readable study reference'));
    });
    pins.filter(pin => pin.model !== model).forEach(pin => {
      const href = 'index.html?model=' + encodeURIComponent(pin.model) + '&landmark=' + encodeURIComponent(pin.id);
      rows.push(row(link(href, pin.label), pin.kind + ', opens the ' + pin.modelLabel + ' model'));
    });
    items.append(...rows.slice(0, LIMIT));
    if (rows.length > LIMIT) items.append(row(document.createTextNode((rows.length - LIMIT) + ' more. Type more of the name to narrow the list.')));
    box.hidden = !rows.length;
    if (rows.length) status.textContent = rows.length + ' matching landmarks and study references.';
  }
  search.addEventListener('input', update);
  document.addEventListener('anatomy-markup', update);

  const wanted = params.get('landmark');
  if (wanted) {
    // Pins are added when the model configuration arrives.
    const open = () => { if (pinFor(wanted)) { observer.disconnect(); showLandmark(wanted); } };
    const observer = new MutationObserver(open);
    observer.observe(viewer, {childList: true});
    open();
  }

  fetch('models/landmark-index.json?v=1')
    .then(response => { if (!response.ok) throw new Error(response.status); return response.json(); })
    .then(data => { index = data; update(); })
    .catch(() => { /* Structure search still works without the landmark index. */ });
})();
