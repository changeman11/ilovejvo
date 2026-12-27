// /mymatch (added 2026-12-28): "who do we play next, is it ready, where's the thread, are we through?"
// Pure: from the live copy of the site to one private message. Tested.
import { matchState, eventPhase, readyNeeded, checkedIn } from '../site-rules/flow.js';
import { schedulePlan } from '../site-rules/autofix.js';
import { checkResult } from '../site-rules/match.js';
import { formatFor } from '../site-rules/season.js';
import { seasonOf } from '../site-rules/award-event.js';
import { profileOf, isApprovedTeam, threadDocId } from './matches.js';
import { esc } from '../views.js';

const at = (ms, style = 'R') => `<t:${Math.round(ms / 1000)}:${style}>`;
const inMatch = (f, teamId) => f.homeTeamId === teamId || f.awayTeamId === teamId;

// Which team this player plays for at an event: their event roster (mix teams, stand-ins), who they
// checked in with, else their club.
export function eventTeam(b, player, teamIds) {
  const roster = Object.entries(b.rosters ?? {}).find(([, r]) => (r.playerIds ?? []).includes(player.id))?.[0];
  const checked = (b.checkins ?? []).find((c) => c.playerId === player.id)?.teamId;
  return [roster, checked, player.teamId].find((id) => id && teamIds.has(id)) ?? null;
}

// The events worth answering about, soonest first: running or coming up (not older than 12 hours).
export function currentEvents(events, now) {
  return [...events].filter((e) => e.published !== false && e.status === 'upcoming' && e.date && now - e.date < 12 * 3600e3)
    .sort((x, y) => x.date - y.date);
}

// The group table as text, with who goes through marked, and the player's team in bold.
function tableText(plan, teamId, name) {
  const letter = Object.keys(plan.groups).find((l) => plan.groups[l].includes(teamId));
  const rows = plan.tables[letter]?.rows ?? [];
  if (rows.length < 2 || !rows.some((r) => r.played)) return '';
  const many = Object.keys(plan.groups).length > 1;
  const direct = plan.places?.direct ?? 0;
  const list = rows.map((r) => {
    const t = `${r.rank}. ${esc(name(r.teamId))} · ${r.wins}W ${r.losses}L · ${r.points} pts`;
    return `${r.rank <= direct ? '🟢' : plan.places?.best === r.rank ? '🟡' : '▫️'} ${r.teamId === teamId ? `**${t}**` : t}`;
  });
  const key = direct ? `\n-# 🟢 goes through${plan.places.best ? ' · 🟡 could go through as one of the best' : ''}` : '';
  return `**${many ? `Group ${letter}` : 'Table'}**\n${list.slice(0, 10).join('\n')}${key}`;
}

// ctx: { events: [event], bundles: [bundle], teams: Map, players: Map, threads: Map docId -> doc,
//        entries: { eventId: [{ teamId }] }, siteUrl }. discordId: who's asking. -> text
export function myMatch(ctx, discordId, now) {
  const { teams, players, threads, siteUrl = '' } = ctx;
  const player = profileOf(discordId, [...players.values()]);
  const link = (path, label) => (siteUrl ? `[${label}](<${siteUrl}${path}>)` : label);
  if (!player) return `Your Discord isn’t linked to an I<3JVO profile yet, so I can’t tell which team you’re on. Sign in at ${siteUrl || 'the site'}/me with Discord, then try again.`;
  const name = (id) => teams.get(id)?.name ?? 'TBC';
  const events = currentEvents(ctx.events, now);
  if (!events.length) return 'No event is on or coming up right now. New ones are announced in Discord and on the site.';
  const planOf = (e, b) => schedulePlan({ event: e, season: seasonOf(e), entries: ctx.entries?.[e.id] ?? [], fixtures: b?.fixtures ?? [], results: b?.results ?? {}, now });

  // The first event they're in; a finished one only when there's nothing newer.
  let pick = null;
  for (const e of events) {
    const b = ctx.bundles.find((x) => x.event.id === e.id) ?? null;
    const plan = planOf(e, b);
    const teamIds = new Set([...plan.teamIds, ...(b?.fixtures ?? []).flatMap((f) => [f.homeTeamId, f.awayTeamId]).filter(Boolean)]);
    const teamId = eventTeam(b ?? {}, player, teamIds);
    if (!teamId) continue;
    const over = b && eventPhase({ ...b, fixtures: [...b.fixtures, ...plan.virtual] }, now).phase === 'done';
    if (!pick || pick.over) pick = { e, b, plan, teamId, over };
    if (!over) break;
  }
  if (!pick) {
    const e = events.find((x) => x.date > now) ?? events[0];
    const club = teams.get(player.teamId);
    const why = !isApprovedTeam(club) ? 'You’re not in a club, and you’re not on a team for it yet.' : `**${esc(club.name)}** isn’t signed up. Your manager does that on the event page.`;
    return `📅 Next event: **${esc(e.title)}**, ${at(e.date, 'f')} (${at(e.date)}).\n${why}\n${link(`/event/${encodeURIComponent(e.id)}`, 'Event page')}`;
  }

  const { e, b, plan, teamId } = pick;
  const head = `🏐 **${esc(e.title)}** · you’re with **${esc(name(teamId))}**`;
  const eventLink = link(`/event/${encodeURIComponent(e.id)}`, 'Event page');
  const real = (b?.fixtures ?? []).filter((f) => !f.virtual);
  if (!b || !real.length) {
    return `${head}\nStarts ${at(e.date, 'f')} (${at(e.date)}). The fixtures are set about 5 minutes before the start; run **/mymatch** again then.\n${eventLink}`;
  }
  const all = { ...b, fixtures: [...real, ...plan.virtual] };
  const out = [head];
  const mine = real.filter((f) => inMatch(f, teamId));
  const left = mine.filter((f) => !b.results[f.id]).map((f) => ({ f, s: matchState(all, f, now) }));
  // On now first, then ready to check in, then the one with the fewest matches in front of it.
  const rank = { open: 0, ready: 1, waiting: 2, break: 2, before: 2, paused: 2 };
  const order = (x) => (x.f.stage === 'playoffs' ? 1e6 : 0) + (x.f.order ?? 0);
  left.sort((x, y) => (rank[x.s.state] ?? 3) - (rank[y.s.state] ?? 3) || order(x) - order(y));
  const next = left[0];
  if (next) {
    const { f, s } = next;
    const opp = f.homeTeamId === teamId ? f.awayTeamId : f.homeTeamId;
    out.push(`**Next: vs ${esc(name(opp))}**${f.label ? ` · ${esc(f.label)}` : ''} · best of ${formatFor(seasonOf(e), f).bestOf}`);
    const need = readyNeeded(e);
    const mineIn = checkedIn(b, teamId).length;
    const theirsIn = checkedIn(b, opp).length;
    const iAmIn = (b.checkins ?? []).some((c) => c.playerId === player.id);
    if (s.state === 'open') out.push('🟢 **It’s on now.** Play it, then report the score.');
    else if (s.state === 'ready') out.push(`✋ **Waiting for check-ins:** your team ${mineIn}/${need}, ${esc(name(opp))} ${theirsIn}/${need}.${iAmIn ? '' : ' **You haven’t checked in yet:** do it on the event page.'}`);
    else if (s.state === 'waiting') {
      out.push(`⏳ **Not yet.** First: ${s.waitingOn.map((w) => {
        const o = w.fixture.homeTeamId === w.teamId ? w.fixture.awayTeamId : w.fixture.homeTeamId;
        return `**${esc(name(w.teamId))}** finish v ${esc(name(o))}`;
      }).join(' and ')}.`);
    } else if (s.state === 'break') out.push(s.opensAt ? `☕ It’s the break. The finals open ${at(s.opensAt)}.` : '☕ It’s the break. Staff open the finals.');
    else if (s.state === 'paused') out.push('⏸️ Staff have paused the event for a moment.');
    else if (s.state === 'before') out.push(`Starts ${at(s.opensAt)}.`);
    const t = threads.get(threadDocId(e.id, f.id));
    out.push([t?.threadId ? `💬 Match post: <#${t.threadId}>` : '', link(`/match/${encodeURIComponent(e.id)}/${encodeURIComponent(f.id)}`, 'Match page')].filter(Boolean).join(' · '));
    if (left.length > 1) out.push(`-# ${left.length - 1} more match${left.length === 2 ? '' : 'es'} after that.`);
  } else {
    const phase = eventPhase(all, now).phase;
    const koOn = (e.finals?.type ?? 'none') !== 'none';
    const inKo = mine.some((f) => f.stage === 'playoffs');
    const last = [...mine].filter((f) => b.results[f.id]).sort((x, y) => order({ f: y }) - order({ f: x }))[0];
    const check = last && checkResult(b.results[last.id].sets, formatFor(seasonOf(e), last));
    const wonLast = Boolean(check?.ok) && (check.winner === 'home') === (last.homeTeamId === teamId);
    if (phase === 'done') out.push(`🏁 The event’s over. GG! ${eventLink}`);
    else if (inKo && wonLast) out.push('✅ **You won your last match.** Your next one shows here once the other side is decided.');
    else if (inKo) out.push('🏁 You’re out of the finals. GG!');
    else if (koOn) {
      const letter = Object.keys(plan.groups).find((l) => plan.groups[l].includes(teamId));
      const rows = plan.tables[letter]?.rows ?? [];
      const row = rows.find((r) => r.teamId === teamId);
      const done = plan.tables[letter]?.done;
      if (done && row && row.rank <= (plan.places?.direct ?? 0)) out.push('✅ **You’re through to the finals!** Your opponent shows here once the other places are decided.');
      else if (plan.virtual.some((f) => f.stage === 'playoffs' && inMatch(f, teamId))) out.push('✅ **You’re through to the finals!** Your match opens soon.');
      else if (done && row?.rank === plan.places?.best && !Object.values(plan.tables).every((t) => t.done)) out.push('🟡 **You might still go through** as one of the best in that place. It’s decided when every group has finished.');
      else if (done && plan.places) out.push('🏁 Your group is finished and you didn’t go through this time. GG!');
      else out.push('✅ You’ve played all your group matches. Whether you go through depends on the rest of your group.');
    } else out.push('✅ You’ve played all your matches.');
  }
  const table = tableText(plan, teamId, name);
  if (table) out.push(table);
  if (next) out.push(eventLink);
  return out.join('\n').slice(0, 1990);
}
