// Admin guide (/admin/guide, admins only, added 2026-11-21): how to do every admin job, step by
// step. "# Section" = a group, "## Job" = one collapsible how-to (same format as the FAQ), with a
// search box that opens the matching jobs.
import { esc, skeleton } from '../../ui.js';
import { markdown, parseFaq } from '../../rules/markdown.js';
import { adminGate, adminBar, bindAuthActions } from './gate.js';

export const title = 'Admin guide';

export function loading() {
  return skeleton([60, 400]);
}

const GUIDE = `# The basics
## Who is an admin?
Anyone with the **Staff** role on Discord is an admin on the site automatically (the bot checks every 5 minutes, and straight away when a role changes). Sign in to the site with that Discord account. Take the role away and admin access goes too. Older username + password admin accounts still work.

## Getting around
Admin pages have their own menu: down the left on a computer, a row you swipe along the top on a phone. "← Back to the site" returns to the normal site.
- **🏠 Home**: the **Needs you** cards (everything waiting on an admin), **Quick jobs**, upcoming events, and past and 🧪 pre-launch events folded underneath.
- **📥 Requests**: result fixes, disputed scores, new clubs, profile claims.
- **📸 Stats to check**: check and publish stats read from screenshots.
- **👥 Clubs & players**: edit any club or player.
- **🎭 Characters**: the community characters on the Home court.
- **🤖 Discord bot**: the bot's switches, timings and quick fixes.
- **📜 Help pages**: edit the FAQ and rules.
- **📘 How-to guide**: this page.
- The 🔔 bell also has an **Admin to-do** section.

## Admin mode on and off
At the top of admin pages: **Admin mode: on**. Turn it off to see the site like a normal player (no admin tools or to-dos). It's remembered on that device only. Fixtures still save at the lock in the background.

## Is anything here permanent?
Most things can be undone by editing again. These can't: **Delete event**, **Clear fixtures** (asks you to type CONFIRM), deleting a player or club, and deleting Discord threads. Every admin change is written to the audit log.

# Setting up an event
## Create an event
1. Admin home → **New exhibition night** or **New tournament**.
2. **Details** is split into sections (jump between them with the buttons at the top): **Basics** (type, status, title, summary, Published, Featured), **When**, **Format**, **Sign-ups**, **Match night**, **Winner role** and **Event page** (table, links). Leave the date or time empty for "TBD". Longer explanations are under **How it works**.
3. Leave **Published** off while you set it up: only admins can see drafts.
4. Tick **★ Feature this event** to pin it on every page (otherwise the next upcoming event is featured).
5. Fill in the **Format** section too, then press **Save** (the bar at the bottom).

## The format
In the Details tab, the **Format**, **Sign-ups** and **Match night** sections. Everything here is for this event only, and the event page's **📜 Event rules** are written from it.
- **Players per game:** 2, 3, 4… on court per team. **Subs allowed:** extra players a team may use at this event (a team can check in players per game + subs; staff can go over after a warning). Shown as "3v3 · 2 subs" on the event page.
- **Matches are best of** and points per set (finals can have their own best-of).
- **Fixtures:** automatic round robin (once, or home and away), or none if you'll add them by hand.
- **Groups:** how many, and the draw (automatic or by hand).
- **Knockout:** none, final, semi-finals or quarter-finals, plus the **🥉 3rd place match**.
- **Show a table**, club sign-ups, **solo sign-ups**.
- **Match night:** run matches by themselves, check-in, break before the finals, stuck-match alerts.
- **Run without staff** (in Match night): for when nobody can watch. The bot forfeits no-shows, settles scores that don't match, fixes flipped scores and publishes clear stats. It says what it did in the match's post, and you can still change anything. Stats it isn't sure about wait on **Stats**.
- **Winner role:** pick a preset (e.g. "🏆 {event} Champion") or a custom name, and the bot gives that Discord role to every player on the winning team once the event is decided. Several events can share one ("🏐 Cup Winner"). **Counts up** gives "🏆 1x Tournament Champion", then 2x, 3x… for players who win more of those events. Tick **Runner-up role too** and the losing finalists get "🥈 1x Tournament Runner-up" (counting up the same way). Turn it off and the role is deleted.
- **MVP:** always the winning team's player. If you pick someone from the losing team, the winners' top scorer is used instead.
- **Discord match threads** for this event.
- **Use suggestion** fills in a sensible setup for the number of teams.

## Publish and open sign-ups
Tick **Published** and save. With club sign-ups on, managers press **Sign up** on the event page until **10 minutes before the start**. With solo sign-ups on, free agents press **Sign up solo**. New events show on the bell for players.

# Teams and rosters
## Add or remove clubs
Event → **Teams & rosters**. Clubs that signed up are listed under **Signed up by their managers**; add any others under **Teams added by admins**, then **Save teams**. Once the fixtures are locked, **Remove** becomes **🏳️ Withdraw** (see "A club leaves mid-event").

A stand-in from outside a club: tick them on that team's roster before the start, so they can check in.

## Solo players and mix teams
In **Solo players**: tick players and **Make team from ticked**, or **Auto-group everyone** (teams of the event's size). **Break up** undoes a mix team. Mix teams only last for this event: players' own clubs don't change. Mix-team players can't vote on scores, so enter their results yourself.

## Groups
**Groups → Set by number of teams** picks the number of groups from who signs up (groups of about 4: up to 5 teams = one group, 6–9 = 2, 10–13 = 3, 14–17 = 4); it's fixed at the lock. Pick a knockout that works for the smallest likely field (semi-finals need 4 teams).

With groups on, the draw is automatic (random but fair) unless you place teams by hand in **Groups** and **Save groups**. **Re-draw everyone automatically** starts again. The full draw is saved at the lock.

# Fixtures
## Automatic fixtures
With automatic fixtures, the schedule shows as a draft while clubs sign up. At the start time **an admin's browser saves it and locks it**, so be on the site around the start. Or press **Lock fixtures now**. Finals are added once both teams are known.

## Clear fixtures
**Clear fixtures** deletes every match that has no result (and its votes), keeps played results, and unlocks the schedule so it rebuilds. Type **CONFIRM** to go ahead. There's no undo.

## Add matches by hand
With automatic fixtures off, add matches on the **Fixtures & results** tab: home, away, date and time, best of, and **Round**. The Round picker has single and double elimination names (Upper Round 1, Lower Round 2, Grand Final…). Plain numbers (1, 2, 3…) are fine too.

## Elimination brackets: fill in the next matches
**🪄 Fill in the next matches** completes the current round from the teams not placed yet, then makes the next round from the winners once a round is scored. Double elimination also makes the lower bracket and the Grand Final.
- Tick teams for a **bye** before filling a round.
- Your own numbering is kept: nothing is renamed.
- The bracket drawing on the event page follows automatically. Switch it (auto / single / double / off) in the 🪄 box.

## Add a 3rd place match later
On a finished event with semi-finals: **Add 3rd place match**. It's saved once both semis are played.

# On the night
## Before the start
- Sign-ups close 10 minutes before the start and the fixtures lock and save 5 minutes before. The bot does this by itself, and opens the finals after the break, so nobody needs to be online (an open admin tab does it too, as a backup).
- Check every club has enough players, and the solo players are in teams.

## Discord reminders
The bot posts in #matches by itself: 24 hours and 2 hours before an event it pings clubs with fewer players than the event's players per game; at the start it pings everyone to check in (or that matches are open); 10 minutes in it pings anyone still not checked in. The event needs a date and time.

## Check-in
With check-in on, players check in once for the event. A match opens when enough players from each team are in. On the event page, staff can press **Check in for them** next to anyone who can't. **Admin: start this match now** starts one match without waiting.

## Running the matches
On the event's **Fixtures & results** tab:
- **Pause** / **Resume** stops and restarts reporting.
- **Open matches now** opens reporting before the start time.
- **Open finals now** ends the break early (or opens the finals if the break is set to wait for an admin).
- **Stuck matches** (disputed, one-sided or no votes for too long) are listed there and on the bell.

## When players call staff
Players press **🙋 Call staff** on a match card. The bot answers what it can; the rest comes to **#staff-desk** as one card per match, with links to its thread and result page.
- **👀 I'm on it** tells the players someone's coming, and stops more pings.
- **✅** closes it. A card nobody closes goes by itself after a day.
- Staff are pinged at most once every 10 minutes per match.

## A club leaves mid-event
Best: **Teams & rosters → 🏳️ Withdraw** next to the club (its manager can do the same in their Club hub). It stays in the tables, and its matches without a score become forfeits within 2 minutes. For one match only, a player of that team presses **🏳️ We forfeit** on the match card in #matches.

Also: if a club in an event that has started is **disbanded** (by its manager or you) or **taken out** of an event with automatic fixtures, the bot records its remaining matches as forfeits within 2 minutes (the other team wins 2–0, no stats). Played results stay. If both teams in a match are gone, it's left for you.

## Disputes and no-shows
When teams vote different scores, look at the screenshots in the match thread or result page and save the right score. Players pick who won when they report, and scores typed the wrong way round are turned round to match. If both teams send the same score but it doesn't go in, the bot saves it on its next check. Reminders for a missing or unreadable screenshot stop after 3; 10–0 forfeits never need one. For a no-show, open the result and record a **forfeit**: the other team wins 2–0 (10–0, 10–0) with no stats.

# Results and stats
## Enter or correct a result
Fixtures & results → the match → result page. Enter the set scores (deciding sets only show when needed), pick the **MVP**, or record a forfeit. Player votes are listed with **Use** to copy one. Saving also closes any open result fixes for that match.

## Read stats from a screenshot
On the result page, press **Read stats** on the end-of-match screenshot. Check the review table: match each line to a player (yellow = check this number), fix any numbers, then **Use these stats** and save. In-game names are remembered, so next time players are matched automatically. The bot usually reads screenshots from match threads by itself.

## Publish stats
**📸 Stats** (/admin/stats) groups matches:
- **✅ Ready to publish:** press **Publish all**.
- **🚩 Check before publishing:** numbers that look too high, or edited by a player. Check, then **Publish anyway**.
- **⏳ Waiting:** no stats yet. If there's no screenshot and no way to get one, **Publish with no stats** keeps the score and shows "No stats".

## Result fixes
Players send fixes with **🛠 Fix this result**. If both teams send the same score it changes by itself. Otherwise it's in **Requests → Result fixes**: correct the result (saving closes the fix), or press **Done** to close it without changes.

# After an event
## Finishing up
- Publish any stats still waiting, and clear result fixes.
- Set **Status** to finished if it doesn't show finished by itself (the podium is worked out from the final, or the table).
- Trophies, podiums and the Champions card update by themselves.
- 🥇 award roles move to this event's stat leaders as soon as its stats are in.
- **🤖 Bot → 🧹 Clear an event's threads** tidies its Discord match threads (this deletes them).

## Recap cards, MVP vote and best predictor
About 10 minutes after the event is over and its stats are in (90 minutes at most), the bot posts in #matches: a link to everyone's **🎴 recap card**, the **🔮 Best Predictor** (who gets the role), and a **community MVP** poll that runs for 24 hours. Nobody is pinged. The winner then shows on the event page. So publish stats first if you can.

To run an event without predictions, untick **🔮 Predictions** under **Event page** in its Details.

# Clubs and players
## Approve clubs and claims
**Requests:** approve or decline new clubs (players they invited get offers when you approve) and profile claims (check it's really them). Old leave requests can be cancelled there too.

## Edit a club or player
**👥 Teams & players:** names, colours, logos, squads, managers, numbers, in-game names. You can move anyone between clubs at any time, even during events. Remove pictures or text that break the rules here.

## Staff badges
In a player's form, set **Staff** to Admin, Mod or Caster. It's a badge only: admin access comes from the Discord Staff role.

## Old pictures
**Move images** on Teams & players copies older pictures from the old image store to Firebase. Only needed once per old picture.

# Discord bot
## Bot control panel
**🤖 Bot** shows whether the bot is online, and lets you switch features on and off (match threads, stats reading, ranked, stat roles, club roles, characters, welcomes) and change timings. Feature changes restart the bot; timings apply straight away.

## Staff desk on Discord
**#staff-desk** (staff only) gets a card for each quick job, every 90 seconds:
- **🆕 New club:** ✅ Approve (founder becomes manager, their invites are sent) or ❌ Decline.
- **🎭 New character:** ✅ Approve (on the Home court) or ❌ Deny.
- **🛠 Result fix:** ✅ Use this score (when the fix has a new score) or ❌ Close, no change. **Open result** goes to the site for anything bigger.
- **📸 Stats waiting:** how many matches need a stats check, with a link to the site.
Pressing a button saves straight to the site and the card shows who did it. Anything dealt with on the site is marked done on Discord too. Every change is in the audit log with the staff member's name.

## Quick fixes
- **🎨 Sync roles now:** fixes everyone's club and award roles.
- **🔄 Check match threads now** and **🔒 Close all open threads**.
- **📌 Post the queue cards again** if a card went missing.
- **♻️ Restart the bot:** back in about 15 seconds; ready checks in progress are cancelled.

## Pickup games
The **🏐 Pickup** section shows the live queue, ready checks, drafts and games. Start a game, cancel a match, set or correct a result, or remove someone from the queue. Discord's **/pickup** admin commands do the same, plus **/pickup setmode** to fix the mode.

## Roles on Discord
Club roles (club colour), Captain (managers), 🎟️ Event Player (everyone in an upcoming or running event: @mention it to reach them all), award roles (one per stat for the leader, named like "Point Machine 👑", from the last event with stats), the TEAM / AWARDS divider roles and site admin from the Staff role are all automatic. Club logos will show after names once the server reaches boost level 2.

# Help pages and characters
## Edit the FAQ and rules
**📜 Help pages** (/admin/help). Formatting: \`# Section\`, \`## Question\` (FAQ), \`- bullet\`, \`**bold**\`, \`[link](https://…)\`. Saving replaces the starter text for everyone. The **Roles** tab and this guide aren't edited here.

## Community characters
The bot picks up pictures from #in-game-characters. **🎭 Characters** lists them as waiting: **Approve** puts them on the Home court, **Deny** keeps them off. You can remove any character later and put it back.

# Troubleshooting
## Fixtures didn't save at the start
No admin was online at the lock. Open the event's Fixtures & results tab (that saves them) or press **Lock fixtures now**.

## A player's stats aren't matched to them
Open the result, set the line to the right player and save. That remembers their in-game name for next time. Also check their in-game name in their player form.

## Someone's Discord roles are wrong
Their profile needs their Discord account (they signed in with Discord). Then **🤖 Bot → 🎨 Sync roles now**.

## Someone needs admin access
Give them the **Staff** role on Discord. It takes up to 5 minutes, then they sign in to the site with Discord.
`;

export async function render() {
  const gate = await adminGate();
  if (gate.html) return { title: 'Admin sign-in', html: `<div class="admin-root">${gate.html}</div>` };
  const groups = parseFaq(GUIDE);
  return `
    <div class="admin-root">
      ${adminBar(gate.user, gate.admin, '/admin/guide')}
      <div class="page-head"><h1>📘 Admin guide</h1><p class="muted">How to do every admin job, step by step. Tap a job to open it, or search.</p></div>
      <form class="stats-search guide-search" role="search" data-guide-search-form>
        <span aria-hidden="true">🔎</span>
        <input type="search" placeholder="Search the guide (e.g. forfeit, bye, stats)" autocomplete="off" data-guide-search aria-label="Search the guide">
      </form>
      <nav class="faq-jump" aria-label="Guide sections">${groups.map((g, i) => `<a href="#guide-${i}">${esc(g.heading)}</a>`).join('')}</nav>
      <div class="stack">
        ${groups.map((g, i) => `
          <section class="faq-group" id="guide-${i}" data-guide-group>
            <h2>${esc(g.heading)}</h2>
            <div class="panel flush faq">${g.items.map((it) => `
              <details data-guide-item data-text="${esc(`${it.q} ${it.a}`.toLowerCase())}"><summary>${esc(it.q)}</summary><div class="prose">${markdown(it.a, { headingLevel: 3 })}</div></details>`).join('')}
            </div>
          </section>`).join('')}
        <p class="panel muted" data-guide-empty hidden>Nothing in the guide matches that. Try another word.</p>
      </div>
    </div>`;
}

export function mount(root) {
  bindAuthActions(root);
  const input = root.querySelector('[data-guide-search]');
  if (!input) return;
  input.form.addEventListener('submit', (e) => e.preventDefault());
  input.addEventListener('input', () => {
    const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const d of root.querySelectorAll('[data-guide-item]')) {
      const hit = words.every((w) => d.dataset.text.includes(w));
      d.hidden = !hit;
      d.open = Boolean(words.length) && hit;
      if (hit) shown++;
    }
    for (const g of root.querySelectorAll('[data-guide-group]')) g.hidden = ![...g.querySelectorAll('[data-guide-item]')].some((d) => !d.hidden);
    root.querySelector('[data-guide-empty]').hidden = shown > 0;
  });
}
