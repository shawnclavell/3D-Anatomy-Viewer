/* Mobile study panels reuse the existing controls and their event handlers. */
(function () {
  'use strict';
  const media = matchMedia('(max-width: 760px), (max-width: 1024px) and (any-pointer: coarse), (max-width: 1100px) and (max-height: 500px) and (orientation: landscape)');
  const landscape = matchMedia('(max-width: 1100px) and (max-height: 500px) and (orientation: landscape)');
  const app = document.querySelector('.app');
  const stage = document.querySelector('.stage');
  const sidebar = document.querySelector('.sidebar');
  const layers = document.getElementById('structureLayers');
  const controls = stage.querySelector('.access-controls');
  const tools = document.getElementById('viewerTools');
  const toolsBody = tools.querySelector('.viewer-tools-body');
  const history = controls.querySelector('.reference-toolbar');
  const fullscreen = document.getElementById('fullscreenBtn');
  const actions = controls.querySelector('.selection__actions');
  const viewer = document.getElementById('viewer');
  const historyHome = document.createComment('History controls home');
  const fullscreenHome = document.createComment('Fullscreen control home');
  const actionsHome = document.createComment('Selection controls home');
  history.before(historyHome);
  fullscreen.before(fullscreenHome);
  actions.before(actionsHome);
  let enabled = false;
  const returnLink = document.body.querySelector(':scope > a');
  const returnHome = document.createComment('Platform return link home');
  if (returnLink) returnLink.before(returnHome);

  const markupToolbar = document.querySelector('.markup-toolbar');
  const markupTools = markupToolbar.querySelector('.markup-toolbar__tools');
  const markupLabels = markupToolbar.querySelector('.markup-labels');
  const markupToolsHome = document.createComment('Markup tools home');
  const markupLabelsHome = document.createComment('Markup labels home');
  markupTools.before(markupToolsHome);
  markupLabels.before(markupLabelsHome);
  const pen = document.getElementById('markupPenBtn');
  const text = document.getElementById('markupTextBtn');
  const resume = document.getElementById('resume3dBtn');
  const markupHomes = [pen, text, resume].map(node => {
    const marker = document.createComment('Markup action home');
    node.before(marker);
    return [node, marker];
  });
  const markupBar = document.createElement('div');
  markupBar.className = 'mobile-markup-bar';
  markupBar.hidden = true;
  const movePanel = document.createElement('button');
  movePanel.type = 'button';
  movePanel.className = 'markup-tool mobile-markup-move';
  movePanel.textContent = 'Move';
  movePanel.setAttribute('aria-label', 'Move annotation panel. Tap for top or bottom; drag or use arrow keys to reposition.');
  let panelDrag = null;
  let skipMoveClick = false;
  function positionPanel(x, y) {
    const workspace = document.getElementById('markupWorkspace').getBoundingClientRect();
    const panel = markupToolbar.getBoundingClientRect();
    x = Math.max(4, Math.min(x, Math.max(4, workspace.width - panel.width - 4)));
    y = Math.max(4, Math.min(y, Math.max(4, workspace.height - panel.height - 4)));
    markupToolbar.style.setProperty('--markup-left', x + 'px');
    markupToolbar.style.setProperty('--markup-top', y + 'px');
    markupToolbar.classList.add('mobile-markup-positioned');
  }
  function currentPanelPosition() {
    const panel = markupToolbar.getBoundingClientRect();
    const workspace = document.getElementById('markupWorkspace').getBoundingClientRect();
    return {x: panel.left - workspace.left, y: panel.top - workspace.top, height: panel.height, areaHeight: workspace.height};
  }
  movePanel.addEventListener('click', () => {
    if (skipMoveClick) { skipMoveClick = false; return; }
    const p = currentPanelPosition();
    positionPanel(p.x, p.y < (p.areaHeight - p.height) / 2 ? p.areaHeight - p.height - 8 : 8);
  });
  movePanel.addEventListener('keydown', event => {
    const delta = {ArrowUp:[0,-20], ArrowDown:[0,20], ArrowLeft:[-20,0], ArrowRight:[20,0]}[event.key];
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    const p = currentPanelPosition();
    positionPanel(p.x + delta[0], p.y + delta[1]);
  });
  movePanel.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    const p = currentPanelPosition();
    panelDrag = {id:event.pointerId, x:event.clientX, y:event.clientY, left:p.x, top:p.y};
    skipMoveClick = false;
    movePanel.setPointerCapture(event.pointerId);
  });
  movePanel.addEventListener('pointermove', event => {
    if (!panelDrag || panelDrag.id !== event.pointerId) return;
    const dx = event.clientX - panelDrag.x, dy = event.clientY - panelDrag.y;
    if (Math.abs(dx) + Math.abs(dy) < 4 && !skipMoveClick) return;
    skipMoveClick = true;
    positionPanel(panelDrag.left + dx, panelDrag.top + dy);
  });
  movePanel.addEventListener('pointerup', () => { panelDrag = null; });
  movePanel.addEventListener('pointercancel', () => { panelDrag = null; skipMoveClick = false; });
  const markupOptions = document.createElement('div');
  markupOptions.id = 'mobileMarkupOptions';
  markupOptions.className = 'mobile-markup-options';
  markupOptions.hidden = true;
  const landscapeOptions = document.createElement('dialog');
  landscapeOptions.className = 'mobile-study-panel landscape-markup-dialog';
  landscapeOptions.setAttribute('aria-label', 'Annotation text and options');
  stage.append(landscapeOptions);
  landscapeOptions.addEventListener('cancel', event => {
    event.preventDefault();
    setOptions(false, true);
  });
  const optionsButton = document.createElement('button');
  optionsButton.type = 'button';
  optionsButton.className = 'markup-tool';
  optionsButton.textContent = 'Options';
  optionsButton.setAttribute('aria-controls', markupOptions.id);
  optionsButton.setAttribute('aria-expanded', 'false');
  const doneOptions = document.createElement('button');
  doneOptions.type = 'button';
  doneOptions.className = 'markup-tool mobile-markup-done';
  doneOptions.textContent = 'Done with options';
  markupOptions.append(doneOptions);
  markupToolbar.append(markupBar, markupOptions);
  function setOptions(open, returnFocus) {
    markupOptions.hidden = !open;
    optionsButton.setAttribute('aria-expanded', String(open));
    if (landscape.matches && enabled) {
      if (open && !landscapeOptions.open) landscapeOptions.showModal();
      if (!open && landscapeOptions.open) landscapeOptions.close();
    } else if (landscapeOptions.open) landscapeOptions.close();
    if (enabled && !landscape.matches && markupToolbar.classList.contains('mobile-markup-positioned')) {
      const p = currentPanelPosition();
      positionPanel(p.x, p.y);
    }
    if (!open && returnFocus) optionsButton.focus();
  }
  optionsButton.addEventListener('click', () => setOptions(markupOptions.hidden, false));
  doneOptions.addEventListener('click', () => setOptions(false, true));
  markupOptions.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOptions(false, true); }
  });
  pen.addEventListener('click', () => { if (enabled) setOptions(false, false); });
  text.addEventListener('click', () => {
    if (!enabled) return;
    setOptions(true, false);
    document.getElementById('markupText').focus();
  });
  document.getElementById('placeMarkupTextBtn').addEventListener('click', () => {
    if (enabled && document.getElementById('markupText').value.trim()) {
      setOptions(false, false);
      text.focus();
    }
  });
  document.addEventListener('anatomy-markup', () => setOptions(false, false));

  function panel(id, title) {
    const dialog = document.createElement('dialog');
    dialog.id = id;
    dialog.className = 'mobile-study-panel';
    dialog.setAttribute('aria-labelledby', id + '-title');
    const heading = document.createElement('h2');
    heading.id = id + '-title';
    heading.textContent = title;
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Close ' + title.toLowerCase();
    close.className = 'mobile-panel-close';
    close.addEventListener('click', () => dialog.close());
    dialog.append(close, heading);
    stage.append(dialog);
    return {dialog, close};
  }
  const searchPanel = panel('mobileSearchPanel', 'Search and structure information');
  const layerPanel = panel('mobileLayerPanel', 'Layers');
  function trigger(label, target) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mobile-study-trigger';
    button.textContent = label;
    button.hidden = true;
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', target.dialog.id);
    button.addEventListener('click', () => {
      tools.open = false;
      target.dialog.showModal();
      if (label === 'Search') document.getElementById('boneSearch').focus();
      else target.close.focus();
    });
    target.dialog.addEventListener('close', () => {
      if (enabled && !(document.fullscreenElement || document.webkitFullscreenElement)) button.focus();
    });
    tools.before(button);
    return button;
  }
  const searchButton = trigger('Search', searchPanel);
  const layerButton = trigger('Layers', layerPanel);

  // Bubble after the button acts. The last undo can disable itself during that click.
  history.addEventListener('click', event => {
    if (!enabled || !tools.open || !event.target.closest('[data-model-reset], [data-viewer-undo]')) return;
    tools.open = false;
    tools.querySelector('summary').focus({preventScroll: true});
  });

  function sync() {
    const active = document.activeElement;
    enabled = media.matches;
    app.classList.toggle('mobile-study-layout', enabled);
    app.classList.toggle('mobile-study-landscape', enabled && landscape.matches);
    stage.classList.toggle('stage--compact', enabled || !!(document.fullscreenElement || document.webkitFullscreenElement));
    movePanel.hidden = enabled && landscape.matches;
    const optionsDestination = enabled && landscape.matches ? landscapeOptions : markupToolbar;
    if (markupOptions.parentElement !== optionsDestination) {
      setOptions(false, false);
      optionsDestination.append(markupOptions);
    }
    if (returnLink) {
      if (enabled && landscape.matches) toolsBody.append(returnLink);
      else returnHome.after(returnLink);
    }
    searchButton.hidden = layerButton.hidden = !enabled;
    if (enabled) {
      markupBar.hidden = false;
      markupBar.append(movePanel, pen, text, optionsButton, resume);
      if (markupTools.parentElement !== markupOptions) markupOptions.append(markupTools, markupLabels);
      if (sidebar.parentElement !== searchPanel.dialog) searchPanel.dialog.append(sidebar);
      if (layers.parentElement !== layerPanel.dialog) layerPanel.dialog.append(layers);
      if (history.parentElement !== toolsBody) toolsBody.append(history);
      if (fullscreen.parentElement !== controls) controls.append(fullscreen);
      if (actions.parentElement !== sidebar.querySelector('.selection')) sidebar.querySelector('.selection').append(actions);
    } else {
      markupBar.hidden = true;
      setOptions(false, false);
      markupToolsHome.after(markupTools);
      markupLabelsHome.after(markupLabels);
      markupHomes.forEach(([node, marker]) => marker.after(node));
      searchPanel.dialog.close();
      layerPanel.dialog.close();
      stage.before(sidebar);
      sidebar.querySelector('.sidebar__header').after(layers);
      historyHome.after(history);
      fullscreenHome.after(fullscreen);
      actionsHome.after(actions);
    }
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      searchPanel.dialog.close();
      layerPanel.dialog.close();
    }
    if (enabled && !landscape.matches && !document.getElementById('markupWorkspace').hidden && markupToolbar.classList.contains('mobile-markup-positioned')) {
      const p = currentPanelPosition();
      positionPanel(p.x, p.y);
    }
    if (active && active.isConnected && document.activeElement !== active && !active.closest('dialog:not([open])')) active.focus({preventScroll:true});
  }
  document.getElementById('boneList').addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!enabled || !button || button.disabled || event.ctrlKey) return;
    searchPanel.dialog.close();
    viewer.focus({preventScroll:true});
  });
  document.querySelectorAll('.skip-links a[href="#boneSearch"]').forEach(link => {
    link.addEventListener('click', () => { if (enabled && !searchPanel.dialog.open) searchPanel.dialog.showModal(); });
  });
  media.addEventListener('change', sync);
  landscape.addEventListener('change', sync);
  document.addEventListener('fullscreenchange', sync);
  document.addEventListener('webkitfullscreenchange', sync);
  window.addEventListener('resize', () => {
    if (enabled && !landscape.matches && !document.getElementById('markupWorkspace').hidden && markupToolbar.classList.contains('mobile-markup-positioned')) {
      const p = currentPanelPosition();
      positionPanel(p.x, p.y);
    }
  });
  sync();
}());
