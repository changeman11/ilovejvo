// App shell: picks the page for the current URL and draws it.
// Links with data-link switch pages without a full reload.
// <select data-nav> dropdowns navigate to the URL in their value.

import * as events from './pages/events.js';
import * as fixtures from './pages/fixtures.js';
import * as stats from './pages/stats.js';
import * as match from './pages/match.js';
import * as player from './pages/player.js';
import * as team from './pages/team.js';
import * as me from './pages/me.js';
import * as club from './pages/club.js';
import * as authCallback from './pages/auth-callback.js';
import * as requests from './pages/admin/requests.js';
import * as adminHome from './pages/admin/home.js';
import * as eventEdit from './pages/admin/event-edit.js';
import * as people from './pages/admin/people.js';
import * as resultEntry from './pages/admin/result.js';
import * as statsList from './pages/admin/stats.js';
import { NotFoundError, onDataChange, stopAdminLive, loadPublicEvents } from './data.js';
import { onAdminChange, onUserChange, currentAdmin, startDiscordSignIn } from './auth.js';
import { renderShell, setSection } from './shell.js';
import './search.js';
import { updateBell } from './notifications.js';
import { updateReel } from './reel.js';
import { updateFeatured } from './featured.js';
import { updateTrophy } from './trophy.js';
import { syncSchedules, adminTick } from './admin-sync.js';
import { startStatsReader, readWaitingStats } from './stats-reader.js';
import { botReadsStats } from './config.js';
import { stopLive, keptNow, swapKept } from './live.js';
import { startChatPanel } from './chat-panel.js';
import './characters.js'; // switches the court picture when characters are on
import * as teamsList from './pages/teams.js';
import * as help from './pages/help.js';
import * as pickup from './pages/pickup.js';
import * as helpEdit from './pages/admin/help-edit.js';
import * as adminGuide from './pages/admin/guide.js';
import * as charactersAdmin from './pages/admin/characters.js';
import * as predict from './pages/predict.js';
import * as recap from './pages/recap.js';
import * as myMatches from './pages/my-matches.js';
import * as botAdmin from './pages/admin/bot.js';
import { setNav } from './nav.js';
import { notice, esc, urls } from './ui.js';

// Path patterns. ":name" parts are passed to the page's render() as params.
// `section` is the menu item to highlight.
// `up` is where "back" goes when there's no previous page on this site (e.g. someone opened a shared link).
const toMenu = () => ({ href: '/', label: 'main menu' });
const toAdmin = () => ({ href: '/admin', label: 'admin' });
const routes = [
  { path: '/', page: events.home, section: '/' },
  { path: '/fixtures', page: fixtures, section: '/fixtures', up: toMenu, tabbed: true },
  { path: '/stats', page: stats, section: '/stats', up: toMenu, tabbed: true },
  { path: '/events', page: events.eventsList, section: '/events', up: toMenu, tabbed: true },
  { path: '/event/:eventId', page: events.eventPage, section: '/events', up: () => ({ href: '/events', label: 'events' }) },
  { path: '/match/:eventId/:fixtureId', page: match, section: '/fixtures', up: (p) => ({ href: urls.event(p.eventId), label: 'the event' }) },
  { path: '/predict/:eventId', page: predict, section: '/events', up: (p) => ({ href: urls.event(p.eventId), label: 'the event' }) },
  { path: '/recap/:eventId', page: recap, section: '/events', up: (p) => ({ href: urls.event(p.eventId), label: 'the event' }) },
  { path: '/recap/:eventId/:playerId', page: recap, section: '/events', up: (p) => ({ href: urls.event(p.eventId), label: 'the event' }) },
  { path: '/player/:playerId', page: player, section: '/stats', up: () => ({ href: '/stats', label: 'stats' }) },
  { path: '/teams', page: teamsList, section: '/teams', up: toMenu, tabbed: true },
  { path: '/team/:teamId', page: team, section: '/teams', up: () => ({ href: '/teams', label: 'teams' }) },
  { path: '/help', page: help, section: '/help', up: toMenu, tabbed: true },
  { path: '/pickup', page: pickup, section: '/pickup', up: toMenu },
  { path: '/me', page: me, section: '/me', up: toMenu },
  { path: '/club', page: club, section: '/club', up: toMenu, tabbed: true },
  { path: '/matches', page: myMatches, section: '/club', up: () => ({ href: '/club', label: 'the Club hub' }) },
  { path: '/auth/discord', page: authCallback, section: '/me' },
  { path: '/admin', page: adminHome, section: '/admin', up: toMenu },
  { path: '/admin/requests', page: requests, section: '/admin', up: toAdmin },
  { path: '/admin/stats', page: statsList, section: '/admin', up: toAdmin },
  { path: '/admin/people', page: people, section: '/admin', up: toAdmin },
  { path: '/admin/guide', page: adminGuide, section: '/admin', up: toAdmin },
  { path: '/admin/help', page: helpEdit, section: '/admin', up: toAdmin, tabbed: true },
  { path: '/admin/characters', page: charactersAdmin, section: '/admin', up: toAdmin },
  { path: '/admin/bot', page: botAdmin, section: '/admin', up: toAdmin },
  { path: '/admin/event/:eventId', page: eventEdit, section: '/admin', up: toAdmin, tabbed: true },
  { path: '/admin/result/:eventId/:fixtureId', page: resultEntry, section: '/admin', up: (p) => ({ href: urls.adminEvent(p.eventId, 'fixtures'), label: 'the event’s fixtures' }) },
];

// ---------- Back button (and Esc), like backing out of a menu in the game ----------
// history.state.trail is the list of pages that led here ([{ href, title }], oldest first), like a stack
// of menus. It never loops:
// - "back" goes to the last page on the trail and takes it off (or "up" when the trail is empty)
// - opening a page that's already on the trail cuts the trail back to it
// - opening a main-menu page (Fixtures, Stats, Club...) starts a fresh trail from the main menu
// - switching tabs or filters on the same page doesn't add a step
const shortTitle = () => {
  const t = document.title.replace(/^\(\d+\)\s*/, ''); // without the bell's "(1) " unread count
  return t === SITE_NAME ? 'main menu' : t.replace(` · ${SITE_NAME}`, '');
};
const here = () => location.pathname + location.search;
const trailNow = () => history.state?.trail ?? [];
if (!history.state?.trail) history.replaceState({ trail: [] }, '');

const pathOf = (href) => new URL(href, location.origin).pathname.replace(/\/+$/, '') || '/';
const isMenuPage = (href) => matchRoute(pathOf(href)).up === toMenu;

// The trail for a page we're about to open from the current one.
function trailFor(href) {
  const trail = trailNow();
  const at = trail.findIndex((t) => t.href === href);
  if (at >= 0) return trail.slice(0, at); // already on the trail: back up to it
  if (pathOf(href) === '/') return [];
  if (pathOf(href) === pathOf(here())) return trail; // same page, other tab/filter
  if (isMenuPage(href)) return [{ href: '/', title: 'main menu' }];
  return [...trail, { href: here(), title: shortTitle() }].slice(-12);
}

function backTarget(route, params) {
  const last = trailNow().at(-1);
  if (last) return { href: last.href, label: last.title };
  return route.up?.(params) ?? null;
}

function backBar(route, params) {
  if (!route.up) return '';
  const target = backTarget(route, params);
  if (!target) return '';
  // Menus made of tabs get a "close" button (it closes the whole menu, never just a tab);
  // pages you drill into get "back to …".
  const button = route.tabbed
    ? `<a class="back-btn close" href="${esc(target.href)}" data-back title="Back to ${esc(target.label ?? 'the previous page')}"><span class="back-arrow" aria-hidden="true">✕</span><span>close</span></a>`
    : `<a class="back-btn" href="${esc(target.href)}" data-back><span class="back-arrow" aria-hidden="true">←</span><span>back${target.label ? ` to ${esc(target.label)}` : ''}</span></a>`;
  return `
    <nav class="backbar" aria-label="${route.tabbed ? 'Close' : 'Back'}">
      ${button}
      <span class="esc-hint" aria-hidden="true"><kbd>esc</kbd></span>
    </nav>`;
}

// Goes to the back target and takes it off the trail (replacing this page, so it can't loop back).
function goBack() {
  const route = matchRoute(pathOf(here()));
  const target = backTarget(route, route.params);
  if (!target) return;
  const trail = trailNow();
  const rest = trail.at(-1)?.href === target.href ? trail.slice(0, -1) : [];
  rememberScroll();
  history.replaceState({ trail: rest }, '', target.href);
  show({ scrollY: scrollMemo.get(target.href) ?? 0 }); // back where you were on that page
}

// ---------- Keeping your place on a page ----------
// Where each page was scrolled to (by address), so going back to it lands where you left it, and
// redraws (live updates, refresh after a save) keep the scroll and any opened sections.
const scrollMemo = new Map();
const rememberScroll = () => {
  scrollMemo.set(here(), window.scrollY);
  if (scrollMemo.size > 50) scrollMemo.delete(scrollMemo.keys().next().value);
};
// Opened <details> sections, by their summary text.
const openSections = (root) => new Set([...root.querySelectorAll('details[open] > summary')].map((s) => s.textContent.trim()));
const reopenSections = (root, open) => {
  if (open.size) root.querySelectorAll('details > summary').forEach((s) => { if (open.has(s.textContent.trim())) s.parentElement.open = true; });
};

document.addEventListener('click', (e) => {
  const link = e.target.closest('a[data-back]');
  if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  goBack();
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
  if (main.querySelector('a[data-back]')) goBack();
});

// Old addresses from earlier versions of the site.
const redirects = { '/exhibitions': '/events?type=exhibition', '/tournaments': '/events?type=tournament', '/manage': '/club' };

const notFound = {
  title: 'Not found',
  loading: () => '',
  render: async () => `${notice('Page not found', ' That link doesn’t go anywhere.', 'x')}<p style="text-align:center;margin-top:16px"><a class="btn" href="/" data-link>Home</a></p>`,
};

function matchRoute(pathname) {
  const parts = pathname.split('/').filter(Boolean);
  for (const route of routes) {
    const pattern = route.path.split('/').filter(Boolean);
    if (pattern.length !== parts.length) continue;
    const params = {};
    const ok = pattern.every((p, i) => {
      if (p.startsWith(':')) {
        params[p.slice(1)] = decodeURIComponent(parts[i]);
        return true;
      }
      return p === parts[i];
    });
    if (ok) return { ...route, params };
  }
  return { page: notFound, params: {}, section: null };
}

const SITE_NAME = 'I<3JVO';
const main = document.getElementById('main');
let renderId = 0;

// quiet: keep the page as it is until the new one is ready (a redraw of the same page, keeping
// the scroll and opened sections). scrollY: where to put the page once drawn (going back).
async function show({ quiet = false, scrollY = null } = {}) {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  if (redirects[path]) {
    history.replaceState(history.state, '', redirects[path]);
    return show();
  }
  stopLive(); // the page being left stops watching for changes
  const route = matchRoute(path);
  const { page, params, section } = route;
  const id = ++renderId;

  setSection(section); // desktop side menu: highlight this page's card
  // Admin pages get a workspace of their own: full width, no player extras (app.css admin-mode).
  document.body.classList.toggle('admin-mode', section === '/admin');
  document.querySelectorAll('.topnav a, .tabbar a').forEach((a) => {
    if (a.getAttribute('href') === section) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  document.title = page === events.home ? SITE_NAME : `${page.title} · ${SITE_NAME}`;
  const back = backBar(route, params);
  if (!quiet) main.innerHTML = back + page.loading();
  try {
    const out = await page.render(params);
    if (id !== renderId) return; // the user already moved on
    const { html, title } = typeof out === 'string' ? { html: out } : out;
    const before = keptNow(main); // parts that carry on through a redraw (e.g. the team chat)
    const y = window.scrollY;
    const open = quiet ? openSections(main) : new Set();
    main.innerHTML = back + html;
    swapKept(main, before);
    reopenSections(main, open);
    if (scrollY != null) window.scrollTo(0, scrollY);
    else if (quiet) window.scrollTo(0, y);
    dirty = false;
    livePill?.remove();
    livePill = null;
    if (title) document.title = `${title} · ${SITE_NAME}`;
    page.mount?.(main);
    renderShell(); // keeps the desktop bars (level, team, next match) up to date after saves
    updateBell({ force: ['/club', '/me'].includes(location.pathname) });
    updateReel();
    updateFeatured();
    updateTrophy();
    syncSchedules().catch(() => 0); // admins only: saves schedules that just locked, finals that are ready
  } catch (err) {
    if (id !== renderId) return;
    if (err instanceof NotFoundError) {
      main.innerHTML = back + notice('Not found', ` ${err.message}.`, 'x');
    } else {
      console.error(err);
      main.innerHTML = back + notice('Couldn’t load this page', ' Check your connection and refresh.', 'x');
    }
  }
}

function navigate(href, { keepScroll = false, replace = false } = {}) {
  // A new version was published while this tab was open: load the next page fresh.
  if (updateWaiting && href !== here()) {
    location.assign(href);
    return;
  }
  if (href === here()) {
    show({ quiet: true }); // the same address again: a redraw, keeping your place
    return;
  }
  const samePage = pathOf(href) === pathOf(here());
  // Going back up to a page on the trail (its "back" link, a breadcrumb): where you left it.
  const backUp = trailNow().some((t) => t.href === href);
  const trail = replace ? trailNow().filter((t) => t.href !== href) : trailFor(href);
  rememberScroll();
  // Tabs and filters on the same page replace the entry, so browser back skips them too.
  if (replace || samePage) history.replaceState({ trail }, '', href);
  else history.pushState({ trail }, '', href);
  if (keepScroll) show({ quiet: samePage, scrollY: window.scrollY });
  else if (backUp) show({ scrollY: scrollMemo.get(href) ?? 0 });
  else {
    window.scrollTo(0, 0);
    show();
  }
}

// refresh() after a save redraws in place: no loading placeholder, same scroll, same open sections.
setNav({ navigate, refresh: () => show({ quiet: true }), refreshQuietly: () => show({ quiet: true }) });

// ---------- Live updates: nobody needs to refresh (data.js keeps every read live) ----------
// When anything on the page changes in the database, the page redraws itself quietly. If the person
// has started filling something in on this page, it waits: a "New changes" button appears instead,
// so their typing is never wiped. The bell, the desktop bars, the reel and the featured card always
// follow straight away.
let dirty = false; // typed or picked something on this page since it was drawn
let livePill = null;
let retryTimer = null;
// (Kept parts such as the team chat survive a redraw, so typing there doesn't count.)
main.addEventListener('input', (e) => { if (!e.target.closest('[data-keep]')) dirty = true; });
main.addEventListener('change', (e) => { if (!e.target.closest('select[data-nav], [data-keep]')) dirty = true; });

const busy = () => {
  const el = document.activeElement;
  return Boolean((el && main.contains(el) && !el.closest('[data-keep]') && el.matches('input, textarea, select, [contenteditable]')) || document.querySelector('dialog[open]'));
};

function showLivePill() {
  if (livePill) return;
  livePill = Object.assign(document.createElement('button'), { type: 'button', className: 'live-pill', textContent: '↻ New changes: show them' });
  livePill.title = 'Something on this page changed. Your unsaved changes here will be lost.';
  livePill.addEventListener('click', () => show({ quiet: true }));
  document.body.appendChild(livePill);
}

function liveRedraw() {
  clearTimeout(retryTimer);
  if (dirty) {
    showLivePill();
  } else if (busy()) {
    retryTimer = setTimeout(liveRedraw, 1500); // clicked into a box: wait until they're done
    return;
  } else {
    show({ quiet: true }); // also redraws the bell, bars, reel and featured card
    return;
  }
  renderShell();
  updateBell({ force: true });
  updateReel();
  updateFeatured();
  updateTrophy();
}
onDataChange(liveRedraw);

// Some things change with the clock, not the data (a match opening at the start time, a stuck
// match, the finals opening after the break). While an event is on, look again every minute.
setInterval(async () => {
  if (document.hidden) return;
  updateBell({ force: true });
  const events = await loadPublicEvents().catch(() => []);
  const now = Date.now();
  const on = events.some((e) => e.status === 'upcoming' && e.date && e.date - now < 30 * 60000 && now - e.date < 12 * 3600000);
  if (on && !dirty && !busy()) show({ quiet: true });
}, 60000);

// "Sign in with Discord" buttons anywhere on the site. Comes back to the Me page.
document.addEventListener('click', (e) => {
  const button = e.target.closest('[data-discord-signin]');
  if (!button) return;
  try {
    startDiscordSignIn('/me');
  } catch (err) {
    const box = button.parentElement.querySelector('.form-error');
    if (box) { box.textContent = err.message; box.hidden = false; } else window.alert(err.message);
  }
});

document.addEventListener('click', (e) => {
  const link = e.target.closest('a[data-link]');
  if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  navigate(link.getAttribute('href'), { keepScroll: link.hasAttribute('data-keep-scroll') });
});

document.addEventListener('change', (e) => {
  const select = e.target.closest('select[data-nav]');
  if (select) navigate(select.value, { keepScroll: true });
});

// Browser back / forward: the page as you left it.
history.scrollRestoration = 'manual';
window.addEventListener('popstate', () => show({ scrollY: scrollMemo.get(here()) ?? 0 }));
// Remember the place on the way out of a page by browser back too (popstate fires after the move).
let scrollTimer = null;
window.addEventListener('scroll', () => { clearTimeout(scrollTimer); scrollTimer = setTimeout(rememberScroll, 150); }, { passive: true });

// The "Admin" menu link appears for admins: the admin login, or a Discord admin (see auth.js currentAdmin).
let adminKey = null;
async function adminChanged() {
  let isAdmin = false;
  try {
    const a = await currentAdmin();
    // The Admin link stays for Discord admins with admin mode off, so they can switch it back on.
    isAdmin = Boolean(a.admin || a.modeOff);
    // A different admin (or none): admin listeners were opened with the old sign-in, so close them.
    const key = `${a.via ?? ''}|${a.user?.uid ?? ''}|${Boolean(a.admin)}`;
    if (adminKey !== null && key !== adminKey) stopAdminLive();
    adminKey = key;
  } catch { /* stay hidden */ }
  document.querySelectorAll('.admin-only').forEach((el) => { el.hidden = !isAdmin; });
  updateBell({ force: true }); // admin to-dos appear (or go) in the bell
  if (isAdmin && !botReadsStats) readWaitingStats(); // read any screenshots that came in while nobody was signed in
}

// Desktop bars and the bell follow the player's sign-in (which can also make someone a Discord admin).
onUserChange(() => {
  renderShell();
  adminChanged();
  startChatPanel(); // the chat panel follows the sign-in (who you post as, your club)
});
onAdminChange(() => {
  adminChanged();
  startChatPanel();
});
// Admin mode switched on or off: redraw everything that shows admin tools.
document.addEventListener('jvo-admin-mode', () => {
  adminChanged();
  startChatPanel();
  show({ quiet: true });
});

show();
// Admin browsers read end-of-match screenshots as they come in (stats-reader.js), unless the bot does.
if (!botReadsStats) startStatsReader();
// An admin tab left open also does the timed jobs (lock fixtures, open finals) every minute, not
// only when a page loads (2026-11-28). Non-admins return at once.
setInterval(() => adminTick().catch(() => 0), 60 * 1000);

// Updates: the service worker is re-checked every 10 minutes (and when the tab comes back). When a
// new version of the site has been published, the next page change does a full load, so a tab left
// open never keeps running old code.
let updateWaiting = false;
if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || updateWaiting) return;
    updateWaiting = true;
    // Tell them: a banner with a refresh button (the next page change also loads fresh).
    const bar = Object.assign(document.createElement('div'), { className: 'update-bar', role: 'status' });
    bar.innerHTML = '<span>✨ The site has been updated.</span><button type="button" class="btn btn-sm">Refresh</button>';
    bar.querySelector('button').addEventListener('click', () => location.reload());
    document.body.appendChild(bar);
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      const check = () => reg.update().catch(() => {});
      setInterval(check, 10 * 60 * 1000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    }).catch(() => {});
  });
}
