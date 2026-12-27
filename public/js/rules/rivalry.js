// Rivalries (added 2026-12-28): two clubs' past meetings, from every event's results.
// Forfeits don't count (nobody played). Pure, tested.
import { checkResult } from './match.js';
import { formatFor } from './season.js';

// bundles: event bundles. skip: `${eventId}/${fixtureId}` left out (the match being looked at), and
// with `before` only meetings from before that match's place in time (so an old match page doesn't
// count games played after it).
// -> { a: wins, b: wins, setsA, setsB, meetings: [{ eventId, fixtureId, title, at, aSets, bSets, winner }] } newest first
export function rivalry(bundles, a, b, { skip = null, before = Infinity } = {}) {
  const meetings = [];
  if (!a || !b || a === b) return { a: 0, b: 0, setsA: 0, setsB: 0, meetings };
  for (const x of bundles) {
    if (x.event?.published === false || x.event?.status === 'cancelled') continue;
    for (const f of x.fixtures) {
      if (f.virtual || !((f.homeTeamId === a && f.awayTeamId === b) || (f.homeTeamId === b && f.awayTeamId === a))) continue;
      if (`${x.event.id}/${f.id}` === skip) continue;
      const r = x.results?.[f.id];
      if (!r || r.forfeit) continue;
      const check = checkResult(r.sets, formatFor(x.season, f));
      if (!check.ok) continue;
      const at = r.enteredAt ?? f.scheduledAt ?? x.event.date ?? 0;
      if (at >= before) continue;
      const aHome = f.homeTeamId === a;
      const aSets = aHome ? check.homeSets : check.awaySets;
      const bSets = aHome ? check.awaySets : check.homeSets;
      meetings.push({ eventId: x.event.id, fixtureId: f.id, title: x.event.title, label: f.label ?? '', at, aSets, bSets, winner: aSets > bSets ? a : b });
    }
  }
  meetings.sort((x, y) => y.at - x.at);
  const sum = (k) => meetings.reduce((n, m) => n + m[k], 0);
  return { a: meetings.filter((m) => m.winner === a).length, b: meetings.filter((m) => m.winner === b).length, setsA: sum('aSets'), setsB: sum('bSets'), meetings };
}

// "Blue Cow lead 3–1" / "All square at 2–2" / "First meeting"
export function rivalryLine(r, nameA, nameB) {
  if (!r.meetings.length) return 'First meeting';
  if (r.a === r.b) return `All square at ${r.a}–${r.b}`;
  return r.a > r.b ? `${nameA} lead ${r.a}–${r.b}` : `${nameB} lead ${r.b}–${r.a}`;
}
