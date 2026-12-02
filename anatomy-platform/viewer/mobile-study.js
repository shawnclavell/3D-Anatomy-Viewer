/* Mobile study panels reuse the existing controls and their event handlers. */
(function () {
  'use strict';
  const media = matchMedia('(max-width: 760px), (max-width: 1024px) and (any-pointer: coarse)');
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

  function sync() {
    const active = document.activeElement;
    enabled = media.matches;
    app.classList.toggle('mobile-study-layout', enabled);
    searchButton.hidden = layerButton.hidden = !enabled;
    if (enabled) {
      if (sidebar.parentElement !== searchPanel.dialog) searchPanel.dialog.append(sidebar);
      if (layers.parentElement !== layerPanel.dialog) layerPanel.dialog.append(layers);
      if (history.parentElement !== toolsBody) toolsBody.append(history);
      if (fullscreen.parentElement !== controls) controls.append(fullscreen);
      if (actions.parentElement !== sidebar.querySelector('.selection')) sidebar.querySelector('.selection').append(actions);
    } else {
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
  document.addEventListener('fullscreenchange', sync);
  document.addEventListener('webkitfullscreenchange', sync);
  sync();
}());
