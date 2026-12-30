/* Link the model's text dialog to the no-3D study references. */
(function () {
  var title = document.getElementById('textStudyTitle');
  if (!title || document.getElementById('coreStudyReferences')) return;
  var paragraph = document.createElement('p');
  var link = document.createElement('a');
  link.id = 'coreStudyReferences';
  link.href = '../study-references.html';
  link.textContent = 'Read core bone and nervous-system study references without 3D';
  paragraph.appendChild(link);
  title.after(paragraph);
})();
