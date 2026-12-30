'use strict';
const targetPicker = document.getElementById('target');
const fields = [
  ['identification', 'Identification', 'Describe the location and recognition cues you use to identify this muscle.'],
  ['attachments', 'Attachments', 'Name its origin and insertion. Distinguish named heads or parts where appropriate.'],
  ['actions', 'Actions', 'Describe its actions and identify the joints involved.'],
  ['innervation', 'Innervation', 'Name its nerve supply. Include the stated levels when supplied by the reference.'],
  ['relationships', 'Relationships', 'Describe its position relative to nearby anatomy and connect its attachments to the relevant bones or tissues.'],
  ['application', 'Movement application', 'Use the movement connection for this muscle. Choose one listed action and explain how its attachments support that action at the relevant joint.'],
];
const storageKey = 'bio201-shoulder-arm-responses-v1';
const lessonQuery = new URLSearchParams(location.search);
if (!lessonQuery.has('assigned') && document.body.dataset.assigned) lessonQuery.set('assigned', document.body.dataset.assigned);
if (!lessonQuery.has('mode') && document.body.dataset.assigned) lessonQuery.set('mode', 'assignment');
const assignedIds = lessonQuery.has('assigned') ? [...new Set(lessonQuery.get('assigned').split(','))] : null;
let lesson;
let exportUrl;
let drafts = {};
let storageAvailable = true;
try { drafts = JSON.parse(localStorage.getItem(storageKey) || '{}'); } catch { drafts = {}; storageAvailable = false; }
if (!drafts || typeof drafts !== 'object' || Array.isArray(drafts)) drafts = {};

function text(parent, tag, value) {
  const element = document.createElement(tag);
  element.textContent = value;
  parent.append(element);
  return element;
}

function studyLink(parameters) {
  if (assignedIds) parameters.set('assigned', assignedIds.join(','));
  if (document.querySelector('[data-mode="assignment"]').getAttribute('aria-pressed') === 'true') parameters.set('mode', 'assignment');
  return 'viewer/index.html?' + parameters;
}

function currentTarget() {
  return lesson.targets.find(target => target.id === targetPicker.value);
}

function entered(target, key) {
  const value = drafts[target.id]?.[key];
  return typeof value === 'string' ? value.trim() : '';
}

function updateProgress() {
  const target = currentTarget();
  const completed = fields.filter(([key]) => entered(target, key));
  document.getElementById('assignment-progress').textContent = target.name + ': ' + completed.length + ' of ' + fields.length + ' responses entered. This counts responses, not correctness.';
  const missing = fields.filter(([key]) => !entered(target, key)).map(([,label]) => label);
  document.getElementById('assignment-remaining').textContent = missing.length ? 'Still blank: ' + missing.join(', ') + '.' : 'All six responses have text. Review them before submitting.';
  const started = lesson.targets.filter(item => fields.some(([key]) => entered(item, key)));
  const untouched = lesson.targets.filter(item => !started.includes(item));
  document.getElementById('assignment-summary').textContent = (started.length ? 'Started: ' + started.map(item => item.name).join(', ') + '.' : 'No responses entered yet.') + (assignedIds && untouched.length ? ' Not started: ' + untouched.map(item => item.name).join(', ') + '.' : '') + ' Prepare your responses when ready to submit in Canvas.';
  document.getElementById('download').disabled = !started.length;
}

function answerFor(target, objective) {
  switch (objective) {
    case 'identification': return target.location + ' ' + target.recognition;
    case 'attachments': return 'Origin — ' + target.origin + '\nInsertion — ' + target.insertion;
    case 'actions': return target.action + '\nUse the attachment descriptions to identify the joint or joints crossed; explain your reasoning.';
    case 'innervation': return target.parts.map(part => part.name.replace(/\.r$/, '') + ' — ' + part.details.innervation).join('\n');
    case 'relationships': return target.location + ' ' + target.recognition + '\nOrigin — ' + target.origin + '\nInsertion — ' + target.insertion;
    case 'application': return 'Reference action — ' + target.action + '\nSupport your explanation using these attachments.\nOrigin — ' + target.origin + '\nInsertion — ' + target.insertion + '\nCompare your explanation with the stated action and discuss the line of pull with your instructor.';
  }
}

function renderTarget() {
  const target = currentTarget();
  const links = document.getElementById('part-links');
  const explore = document.getElementById('explore-content');
  const review = document.getElementById('review-content');
  const form = document.getElementById('assignment-form');
  const sources = document.getElementById('sources');
  for (const element of [links, explore, review, form, sources]) element.replaceChildren();
  const movement = document.getElementById('movement-content');
  movement.replaceChildren();
  text(movement, 'p', target.name + ' — ' + target.action);
  for (const connection of target.movementConnections) {
    const activity = document.createElement('article');
    if (connection === 'shoulder') {
      text(activity, 'h3', 'Shoulder movement activity');
      text(activity, 'p', 'Choose a listed shoulder action for ' + target.name + '. Describe how the arm changes position relative to the trunk. Use the muscle’s origin and insertion to explain its pull across the shoulder joint. Distinguish the heads or parts when their actions differ.');
      const parameters = new URLSearchParams({model:'shoulder-arm', structure:target.parts[0].name, return:'shoulder-arm', course:target.id, view:'Right Shoulder — Context'});
      text(activity, 'a', 'Inspect this muscle at the shoulder').href = studyLink(parameters);
      if (['MUSC-031', 'MUSC-032'].includes(target.id)) {
        const motion = document.createElement('p');
        text(motion, 'a', 'Open shoulder abduction and return').href = 'movements/index.html?movement=shoulder&course=' + target.id;
        activity.append(motion);
        const guide = document.createElement('p');
        text(guide, 'a', 'Read the shoulder movement sequence and practice answers').href = 'movements/study.html#shoulder';
        activity.append(guide);
        text(activity, 'p', 'The joint-motion demonstration keeps the scapula fixed and rotates the arm from the source-rest pose. Muscle deformation and full shoulder-girdle motion require further modeling.');
      } else {
        text(activity, 'p', 'Use the anatomy model and text references for this action. Its corresponding movement animation is in preparation.');
      }
    } else {
      const isElbow = connection === 'elbow';
      text(activity, 'h3', isElbow ? 'Elbow movement study' : 'Forearm rotation study');
      text(activity, 'p', isElbow
        ? 'Compare the selected muscle’s elbow action with the flexion and extension sequence. Identify the fixed upper arm and moving forearm and hand.'
        : 'Compare the selected muscle’s forearm action with the radius-and-hand rotation study. The illustrative axis and rotation direction remain under instructor review.');
      text(activity, 'a', 'Open ' + connection + ' movement study').href = 'movements/index.html?movement=' + connection;
      const guide = document.createElement('p');
      text(guide, 'a', 'Read the movement sequence and practice answers').href = 'movements/study.html#' + connection;
      activity.append(guide);
    }
    movement.append(activity);
  }
  for (const part of target.parts) {
    const parameters = new URLSearchParams({model:'shoulder-arm', structure:part.name, return:'shoulder-arm', course:target.id});
    const link = text(links, 'a', part.name.replace(/\.r$/, ' (right)'));
    link.href = studyLink(parameters);
    link.className = 'part-link';
  }
  text(explore, 'h3', target.name);
  text(explore, 'p', target.location);
  text(explore, 'p', target.recognition);
  const description = document.createElement('dl');
  for (const [label, value] of [['Origin',target.origin],['Insertion',target.insertion],['Actions',target.action],['Innervation',answerFor(target,'innervation')]]) {
    text(description, 'dt', label);
    text(description, 'dd', value);
  }
  explore.append(description);
  for (const [key, label, prompt] of fields) {
    const question = document.createElement('article');
    text(question, 'h3', label);
    text(question, 'p', prompt);
    const answer = document.createElement('details');
    text(answer, 'summary', 'Reveal reference answer');
    text(answer, 'p', answerFor(target, key)).className = 'preserve-lines';
    question.append(answer);
    review.append(question);
    const field = document.createElement('div');
    field.className = 'response-field';
    const labelElement = text(field, 'label', label + ' — ' + prompt);
    labelElement.htmlFor = 'response-' + key;
    const input = document.createElement('textarea');
    input.id = 'response-' + key;
    input.name = key;
    input.rows = 4;
    input.value = typeof drafts[target.id]?.[key] === 'string' ? drafts[target.id][key] : '';
    input.addEventListener('input', () => {
      document.getElementById('export-result').hidden = true;
      if (!drafts[target.id] || typeof drafts[target.id] !== 'object') drafts[target.id] = {};
      drafts[target.id][key] = input.value;
      try {
        localStorage.setItem(storageKey, JSON.stringify(drafts));
        storageAvailable = true;
        document.getElementById('draft-status').textContent = 'Responses saved in this browser.';
      } catch {
        storageAvailable = false;
        document.getElementById('draft-status').textContent = 'Browser saving is unavailable. Download your responses before leaving this page.';
      }
      updateProgress();
    });
    field.append(input);
    form.append(field);
  }
  const references = [{title:'BIO201 atlas anatomy reference',url:target.source}, ...target.parts.flatMap(part => part.details.sources || [])];
  const seen = new Set();
  for (const reference of references) {
    if (seen.has(reference.url)) continue;
    seen.add(reference.url);
    const paragraph = document.createElement('p');
    text(paragraph, 'a', reference.title).href = reference.url;
    sources.append(paragraph);
  }
  text(sources, 'p', target.reviewStatus);
  document.getElementById('draft-status').textContent = storageAvailable ? 'Responses are kept separately for each muscle in this browser on this device. Saving here does not submit to Canvas.' : 'Browser saving is unavailable. Download or copy your responses before leaving this page.';
  updateProgress();
  document.getElementById('export-result').hidden = true;
  const url = new URL(location.href);
  url.searchParams.set('target', target.id);
  history.replaceState(null, '', url);
  document.querySelector('nav a[href^="viewer/"]').href = studyLink(new URLSearchParams({model:'shoulder-arm',return:'shoulder-arm',course:target.id}));
}

document.querySelectorAll('[data-mode]').forEach(button => {
  button.addEventListener('click', () => {
    document.querySelectorAll('[data-mode]').forEach(control => {
      const active = control === button;
      control.setAttribute('aria-pressed', String(active));
      document.getElementById(control.dataset.mode).hidden = !active;
    });
    document.getElementById(button.dataset.mode + '-title').focus();
    const url = new URL(location.href);
    url.searchParams.set('mode', button.dataset.mode);
    history.replaceState(null, '', url);
    document.querySelector('nav a[href^="viewer/"]').href = studyLink(new URLSearchParams({model:'shoulder-arm',return:'shoulder-arm',course:currentTarget().id}));
    document.querySelectorAll('#part-links a, #movement-content a[href^="viewer/"]').forEach(link => {
      const href = new URL(link.href);
      href.searchParams.set('mode', button.dataset.mode);
      link.href = href;
    });
  });
});
targetPicker.addEventListener('change', renderTarget);
document.getElementById('assignment-form').addEventListener('submit', event => event.preventDefault());
document.getElementById('download').addEventListener('click', () => {
  const content = ['BIO201 — Shoulder and arm muscles', 'Written responses', 'Submit this file or paste its contents in the Canvas assignment as instructed. Preparing this file does not submit it.', ''];
  if (assignedIds) content.push('Assigned muscles: ' + lesson.targets.map(target => target.name).join(', '), '');
  let responseCount = 0;
  for (const target of lesson.targets) {
    if (!assignedIds && !fields.some(([key]) => entered(target, key))) continue;
    responseCount++;
    content.push(target.id + ' — ' + target.name);
    content.push(fields.filter(([key]) => entered(target, key)).length + ' of 6 responses entered');
    for (const [key, label] of fields) content.push(label, entered(target, key) || '(No response)', '');
  }
  if (!responseCount) return;
  if (exportUrl) URL.revokeObjectURL(exportUrl);
  exportUrl = URL.createObjectURL(new Blob([content.join('\n')], {type:'text/plain;charset=utf-8'}));
  const link = document.getElementById('response-file');
  link.href = exportUrl;
  document.getElementById('response-copy').value = content.join('\n');
  document.getElementById('export-result').hidden = false;
  document.getElementById('draft-status').textContent = 'Responses prepared. Download the file or copy the text, then submit it in Canvas. Nothing has been submitted yet.';
  link.focus();
});
fetch('shoulder-arm.json?v=2').then(response => {
  if (!response.ok) throw new Error('Lesson unavailable');
  return response.json();
}).then(data => {
  lesson = data;
  if (assignedIds) {
    if (!assignedIds.length || assignedIds.some(id => !lesson.targets.some(target => target.id === id))) throw new Error('Unknown assignment target');
    lesson = {...lesson, targets: lesson.targets.filter(target => assignedIds.includes(target.id))};
  }
  for (const target of lesson.targets) text(targetPicker, 'option', target.name).value = target.id;
  const requested = new URLSearchParams(location.search).get('target');
  if (lesson.targets.some(target => target.id === requested)) targetPicker.value = requested;
  targetPicker.disabled = false;
  document.getElementById('scope').textContent = assignedIds ? 'Assigned muscles: ' + lesson.targets.map(target => target.name).join(', ') + '. Complete six responses for each.' : '13 course targets · 20 right-side muscle parts · Shoulder joint and arm/elbow groups from your BIO201 atlas.';
  renderTarget();
  if (['explore','review','assignment'].includes(lessonQuery.get('mode'))) document.querySelector('[data-mode="' + lessonQuery.get('mode') + '"]').click();
}).catch(() => { document.getElementById('scope').textContent = 'The lesson or assigned muscle list could not load. Check the assignment link with your instructor, or reload the page.'; });
