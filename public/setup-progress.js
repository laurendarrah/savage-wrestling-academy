// Registration progress bar (issue #427; Justin's decision of Nov 30): the family's set-up steps at the top of the
// waiver, the Parent Consent Form and Choose training, so a parent always sees what is done and what is left. The family
// page shows the same steps in its "Get set up" card. The steps come from GET /api/family?progress=1
// (lib/setup-progress.ts). When every step is done the bar says "All steps complete — you're ready to train!" until
// the first booked session has passed; then the server answers show:false and nothing is drawn.
// A page puts <div id="setupProgress" hidden></div> where the bar goes and loads this script. SetupProgress.refresh()
// asks again, for after a signature or a booking. Coaches signing their contract on the same page (/contract) get no bar.
(function (root) {
  const PAGES = ['/family', '/waiver', '/consent', '/register'];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const COMPLETE = 'All steps complete — you’re ready to train!';
  // Choose training leads to the program, plan or practice the family picked before signing up (issue #534), when this
  // browser remembers one (public/registration-return.js).
  function stepHref(href) {
    const saved = root.SavageReturn && typeof root.SavageReturn.peek === 'function' ? root.SavageReturn.peek() : '';
    return href === '/register' && saved.startsWith('/register') ? saved : href;
  }

  // The bar's markup for a progress answer, or '' when nothing should show.
  function html(p, here) {
    if (!p || !Array.isArray(p.steps) || !p.steps.length || !p.show) return '';
    const total = p.steps.length, done = p.steps.filter(s => s.done).length, pct = Math.round(100 * done / total);
    const current = p.steps.find(s => !s.done);
    const head = done === total
      ? '<p class="sp-title sp-complete"><span class="sp-check" aria-hidden="true">✓</span> ' + esc(COMPLETE) + '</p>'
      : '<p class="sp-title">Registration <span class="sp-count">' + done + ' of ' + total + ' done</span></p>';
    const steps = p.steps.map((s, i) => {
      const state = s.done ? 'done' : s === current ? 'current' : 'todo';
      const label = '<span class="sp-mark" aria-hidden="true">' + (s.done ? '✓' : i + 1) + '</span><span class="sp-name">' + esc(s.title) + '</span>'
        + '<span class="sp-sr"> — ' + (s.done ? 'done' : 'still to do') + '</span>';
      const isHere = here && s.href.split('#')[0] === here;
      const body = isHere ? '<span class="sp-step">' + label + '</span>' : '<a class="sp-step" href="' + esc(stepHref(s.href)) + '">' + label + '</a>';
      return '<li class="sp-' + state + '"' + (isHere ? ' aria-current="step"' : '') + '>' + body + '</li>';
    }).join('');
    return head + '<div class="sp-bar" role="progressbar" aria-label="Registration progress" aria-valuemin="0" aria-valuemax="' + total
      + '" aria-valuenow="' + done + '" aria-valuetext="' + done + ' of ' + total + ' steps done"><span style="width:' + pct + '%"></span></div>'
      + '<ol class="sp-steps">' + steps + '</ol>';
  }

  function draw(box, p, here) {
    const markup = html(p, here);
    box.innerHTML = markup;
    box.hidden = !markup;
    if (box.classList) box.classList.toggle('sp-all-done', !!markup && p.steps.every(s => s.done));
  }

  async function refresh() {
    if (typeof document === 'undefined') return null;
    const box = document.getElementById('setupProgress'), here = root.location ? root.location.pathname : '';
    if (!box || !PAGES.includes(here)) return null;
    try {
      const r = await fetch('/api/family?progress=1', {cache: 'no-store'});
      if (!r.ok) { box.hidden = true; return null; }
      const p = await r.json();
      draw(box, p, here);
      root.dispatchEvent && typeof CustomEvent === 'function' && root.dispatchEvent(new CustomEvent('setup-progress', {detail: p}));
      return p;
    } catch { return null; }
  }

  root.SetupProgress = {html, draw, refresh, COMPLETE};

  if (typeof document !== 'undefined' && document.head && document.createElement && !document.getElementById('setup-progress-style')) {
    const style = document.createElement('style');
    style.id = 'setup-progress-style';
    style.textContent = '#setupProgress{background:var(--swa-surface,#fff);border:1px solid var(--swa-line);border-left:6px solid var(--swa-red);border-radius:10px;padding:var(--swa-s-12) var(--swa-s-16);margin:0 0 var(--swa-s-16)}'
      + '#setupProgress.sp-all-done{border-left-color:var(--swa-ok);background:var(--swa-ok-bg)}'
      + '#setupProgress .sp-title{margin:0;font-weight:700;display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}'
      + '#setupProgress .sp-count{font-weight:600;color:var(--swa-muted)}'
      + '#setupProgress .sp-complete{display:block;color:var(--swa-ok);font-size:var(--swa-t-17)}'
      + '#setupProgress .sp-bar{height:8px;border-radius:4px;background:var(--swa-line);margin:var(--swa-s-8) 0;overflow:hidden}'
      + '#setupProgress .sp-bar span{display:block;height:100%;background:var(--swa-red);border-radius:4px;transition:width .3s}'
      + '#setupProgress.sp-all-done .sp-bar span{background:var(--swa-ok)}'
      + '#setupProgress .sp-steps{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px}'
      + '#setupProgress .sp-step{display:inline-flex;align-items:center;gap:6px;min-height:32px;padding:2px 10px 2px 4px;border-radius:16px;border:1px solid var(--swa-line);background:var(--swa-surface,#fff);color:var(--swa-ink);font-size:var(--swa-t-15);text-decoration:none}'
      + '#setupProgress a.sp-step:hover{border-color:var(--swa-ink)}'
      + '#setupProgress .sp-mark{display:inline-grid;place-items:center;width:24px;height:24px;border-radius:50%;background:var(--swa-ground);color:var(--swa-muted);font-weight:700;font-size:var(--swa-t-13)}'
      + '#setupProgress .sp-done .sp-mark{background:var(--swa-ok);color:#fff}'
      + '#setupProgress .sp-done .sp-step{color:var(--swa-ok)}'
      + '#setupProgress .sp-current .sp-mark{background:var(--swa-red);color:#fff}'
      + '#setupProgress .sp-current .sp-step{border-color:var(--swa-red);font-weight:700}'
      + '#setupProgress [aria-current] .sp-step{box-shadow:0 0 0 2px var(--swa-ink) inset}'
      + '#setupProgress .sp-sr{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}';
    document.head.appendChild(style);
  }
  if (typeof document !== 'undefined' && document.getElementById) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh); else refresh();
  }
})(globalThis);
