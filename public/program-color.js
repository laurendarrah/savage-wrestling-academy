// The program color of a session (issue #435), for every practice box: the owner dashboard's and the coach home's
// Tonight on the mat, the family home's and a wrestler's Next up, and the entry pass. SWA Development is white, SWA
// Intermediate gray, SWA Advanced black and SWA Red red (issue #450; the --swa-prog-* tokens in public/savage.css); extra
// practices, camps and events are the event gold; a lesson, or anything else, has no color and keeps the box as it was.
// ProgramColor.cls({type, program}) gives ' prog prog-development' and so on, or '' (ready to append to a class list).
// ProgramColor.fromKey('practice:Intermediate:2026-12-01:18:00') reads a session key into {type, program} (issue #439).
// ProgramColor.dot(session) is a small round swatch to put beside a session's name in a list or on a button.
// The colors themselves are in public/savage.css (.prog-development and the others set --prog-bg, --prog-ink,
// --prog-sub and --prog-line), so each page only places the class.
(function (root) {
  const PROGRAM = {Elementary: 'prog-development', Intermediate: 'prog-intermediate', Advanced: 'prog-advance', Womens: 'prog-women'};
  function name(s) {
    if (!s) return '';
    if (s.type === 'practice') return PROGRAM[s.program] || '';
    return s.type === 'live' || s.type === 'event' ? 'prog-event' : '';
  }
  const cls = s => { const n = name(s); return n ? ' prog ' + n : ''; };
  function fromKey(key) {
    const [type, id] = String(key || '').split(':');
    return type === 'practice' ? {type, program: id} : type === 'live' || type === 'event' ? {type} : null;
  }
  const dot = s => { const n = name(s); return n ? '<i class="prog-dot ' + n + '" aria-hidden="true"></i>' : ''; };
  root.ProgramColor = {name, cls, fromKey, dot, PROGRAM};
})(globalThis);
