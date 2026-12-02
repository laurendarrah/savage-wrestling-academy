// Delete after typing DELETE (issue #388): the owner clicks Delete, reads what will happen, types DELETE, then confirms. Used on
// pages where test data is cleaned up for good. The server checks the typed word too (lib/delete-confirm.ts), so
// this box is the way to it, not the guard.
//
//   SwaDelete.open(box, {warning: 'What happens, in plain words.', label: 'Delete for good', run: async typed => {…}})
//
// `box` is an empty element on the page. `run` receives the typed word and throws an Error with a message to show.
// Another phrase (issue #447): {word: 'CANCEL MEMBERSHIP', busy: 'Canceling…', keep: 'Keep membership'} asks for that
// instead, in any capitals; `keep` names the button that closes the box when "Cancel" would read as the action itself.
(function () {
  var norm = function (v) { return String(v == null ? '' : v).trim().replace(/\s+/g, ' ').toLowerCase(); };
  var matches = function (v, word) { return norm(v) === norm(word || 'DELETE'); };
  function close(box) { box.hidden = true; box.innerHTML = ''; }
  function open(box, opts) {
    box.hidden = false;
    var word = opts.word || 'DELETE';
    box.innerHTML = '<p class="del-warn"></p><label class="del-label"><span class="del-ask"></span><input class="del-input" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="40"></label>'
      + '<div class="del-row"><button type="button" class="danger del-go" disabled>Delete for good</button><button type="button" class="quiet del-cancel">Cancel</button></div><p class="del-note" role="status" aria-live="polite"></p>';
    var q = function (s) { return box.querySelector(s); }, input = q('.del-input'), go = q('.del-go'), note = q('.del-note');
    q('.del-warn').textContent = opts.warning;
    q('.del-ask').textContent = 'Type ' + word + ' to confirm';
    if (opts.keep) q('.del-cancel').textContent = opts.keep;
    if (box.classList) box.classList.toggle('del-long', word.length > 12);
    if (opts.label) go.textContent = opts.label;
    go.disabled = true;
    input.oninput = function () { go.disabled = !matches(input.value, word); };
    input.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); if (!go.disabled) go.onclick(); } else if (e.key === 'Escape') close(box); };
    q('.del-cancel').onclick = function () { close(box); };
    go.onclick = async function () {
      if (!matches(input.value, word)) return;
      go.disabled = true; input.disabled = true; note.textContent = opts.busy || 'Deleting…';
      try { await opts.run(input.value.trim()); }
      catch (e) { note.textContent = e && e.message ? e.message : opts.failed || 'That could not be deleted. Try again.'; go.disabled = false; input.disabled = false; }
    };
    if (input.focus) input.focus();
  }
  window.SwaDelete = {open: open, close: close, matches: matches};
})();
