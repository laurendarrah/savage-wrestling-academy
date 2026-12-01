// The unread badge on Messages (issue #440; Justin's request of Dec 1): a red circle with the number of messages,
// announcements and notices the family hasn't opened, on the phone tab bar and the top bar's Messages link, on every
// family page (lib/page-chrome.ts puts both badges, marked data-inbox-badge, and this script on those pages).
// It asks GET /api/inbox?count=1 when the page opens, when the page comes back into view, and every minute while it is
// in view. InboxBadge.set(n) updates it at once (the Messages page calls it after marking messages read);
// InboxBadge.refresh() asks again.
(function (root) {
  const label = n => (n > 9 ? '9+' : String(n)) + '<span class="swa-sr"> new</span>';
  function set(n) {
    if (typeof document === 'undefined') return;
    n = Math.max(0, Number(n) || 0);
    for (const b of document.querySelectorAll('[data-inbox-badge]')) { b.innerHTML = n ? label(n) : ''; b.hidden = !n; }
  }
  let busy = false;
  async function refresh() {
    if (busy || typeof fetch !== 'function') return;
    busy = true;
    try {
      const r = await fetch('/api/inbox?count=1', {cache: 'no-store'});
      if (r.ok) { const d = await r.json(); set(d.unread); }
    } catch {} finally { busy = false; }
  }
  root.InboxBadge = {set, refresh, label};
  if (typeof document !== 'undefined' && document.addEventListener) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh); else refresh();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
    if (typeof setInterval === 'function') setInterval(() => { if (document.visibilityState !== 'hidden') refresh(); }, 60000);
  }
})(globalThis);
