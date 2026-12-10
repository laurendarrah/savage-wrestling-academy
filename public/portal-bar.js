// The public pages' bar (issue #545): someone already signed in sees My account (their own home) instead of Sign in and
// Create account. Signed out, or if the check fails, the bar stays as it is.
(() => {
  const guests = [...document.querySelectorAll('.swa-bar [data-portal-guest]')];
  if (!guests.length || typeof fetch !== 'function') return;
  fetch('/api/auth', {cache: 'no-store', credentials: 'same-origin'}).then(r => (r.ok ? r.json() : null)).then(body => {
    if (!body || !body.user) return;
    const mine = document.createElement('a');
    mine.href = '/'; mine.className = 'swa-bar__cta'; mine.textContent = 'My account';
    guests[0].replaceWith(mine);
    for (const a of guests.slice(1)) a.remove();
  }).catch(() => {});
})();
