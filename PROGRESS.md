# Progress board (shared by Claude and ChatGPT)

Newest first. Each work session adds an entry: what changed, deployed or not, what's left. Keep entries short. The full feature notes live in `CLAUDE.md`.

## Current state (2026-10-24)

- **Live site:** https://i-love-jvo.web.app, includes the typed CONFIRM safeguard for Clear fixtures. Service worker cache `jvo-shell-v54`.
- **Repository:** https://github.com/changeman11/ilovejvo (`main`). Pull before working, push after each commit. It's public right now; the owner may switch it to private.
- **Tests:** 179 passing (`npm test`).
- **Bot:** running on AWS (`jvo-bot`): pickup, 1v1 ranked, club roles and welcomes are on.

### Needs testing for real
- Match night flow (opening per team, captain confirm, break, live board): first real run is DEMO EXHIBITION NIGHT, 2026-10-24 6 pm AEDT. An admin must have the site open around 5:50 pm (fixture lock) and when the group stage ends (finals).
- (Bot: 1v1 ranked and welcome messages both worked for real on 2026-10-24.)

### Open / unfinished
- Event page fixtures "clean format" tidy-up: asked by the owner, interrupted, not done; confirm what they want.
- Bot hosting is on AWS free credits (temporary); Oracle free tier sign-up was stuck.
- Custom domain ilovejvo.com: status unconfirmed.

## Log

- **2026-12-28 (Claude):** Predictions: a player thought their champion pick was locked in. It never was, but the page didn't say so; now it does, and there's a "Take it back" link (rules allow clearing a pick while it's open). FAQ + event rules updated. Checked on the emulator in a real browser. Rules + site deployed (sw v126), no bot change.

- **2026-12-28 (Claude):** Night extras, picked by the owner from a list: /mymatch, 🙋 Call staff, predictions, recap cards, community MVP vote, head to head (details in CLAUDE.md "Night extras"). Stand-in button, availability, scrim finder and pickup seasons were NOT picked. New rules checked on the emulator (19 checks), pages looked at in a headless browser on a copy of public data. FAQ, roles, event rules text and admin guide updated. Site (sw v125) + rules deployed, bot uploaded. Also fixed: every bot start made an empty #match-threads and deleted it again. Not tried on real Discord yet: the Call staff buttons, /mymatch, the after-event post and poll (first real run: 9 Jan 2027).

- **2026-12-27 (Claude):** A real 10–0, 10–0 win still gets its screenshot read (only recorded forfeits skip it). Site sw v124, bot uploaded.

- **2026-12-27 (Claude):** Tourney-night fixes from the staff pings (details in CLAUDE.md "Tourney-night fixes"): 🏳️ We forfeit button, no screenshot nagging for 10–0 forfeits, screenshot reminders capped at 3, "Who won?" on both score forms (backwards scores turned round), bot saves agreed scores nobody saved, 🏳️ Withdraw after the lock (manager + staff). New rules tested on the emulator (8 checks), tests pass, rehearsal same as before the change (the final's stats wait for staff in both). Site (sw v123) + rules deployed, bot uploaded. FAQ, event rules text and admin guide updated. On restart the bot deleted the old #match-threads channel (planned since 21 Nov, retireOldChannel).

- **2026-12-27 (Claude):** **Groups set by number of teams** (`groups.count: 'auto'`, `groupCount(event, teamCount)` uses `suggestSetup()`; after the lock the saved draw decides): event form option "Set by number of teams", event rules text, FAQ, admin guide, test. Site deployed (sw v122), bot uploaded. Created **2027 DEBUT TOURNEY - 5v5** (`r7kDj2DZEppkMxFioYmd`, Sat 9 Jan 2027 7pm AEDT, 5v5 + 1 sub, auto groups, semis + 3rd place + Bo5 final, run without staff, tally winner role, runner-up role, featured; TOURNAMENT 3 unfeatured). Announced in #announcements with @Community (owner OK'd) + 24 h poll 5v5 vs 6v6 court. Looked through staff pings on the Launch Cup / T2 / T3 nights: findings in the chat, fixes not started.

- **2026-12-27 (Claude):** Assistant admin account so the owner doesn't have to sign in: `tools/agent/admin.mjs` (get/list/query/update/set/delete, `--dry`), own Firebase account `claude-admin@users.ilovejvo.com` (uid `7Eqcpj2GcvRFSxi8MSMgBjBDZ0v2`, created; password in git-ignored `tools/agent/.env`). Saves are stamped and audited like the site's. Tested on the emulators with the real rules. Owner added `/admins/7Eqcpj2GcvRFSxi8MSMgBjBDZ0v2`; `whoami` confirms admin access on live.

- **2026-12-27 (Claude):** Handover refreshed for picking the project up in another harness (T3 Code): HANDOVER.md "Start here" (state, commands, what not to do, open items), AGENTS.md made harness-neutral. No code changes.

- **2026-12-18 (Claude):** Home court character saved to the player's account (`players.character`, picture name or null = take turns; `characters.js` reads it when signed in and saves on pick; rules allow it in the owner's profile edit). Still saved on the device too. FAQ "Your character" added. Tested in the emulator (new device gets the account's pick).

- **2026-12-17 (Claude):** Club roles and the Captain role are pingable (`mentionable`): new ones made that way, older ones switched on by the bot (`club-roles.js`; `editRole` takes `mentionable`). All 24 checked on Discord. FAQ updated.

- **2026-12-12 (Claude):** TOURNAMENT 3 - 4v4 created (Sun 13 Dec 8pm AEDT, `8XaFvbLF2nFUubEnb2xX`, flow.auto on). **Stats reader v4** for the game's new screens: names read by team colour (rank shields, numbers and icons ignored), light-theme and bannered/cropped match-details pop-ups, MVP badge, club tags ("OM BT"), 105 players' name pictures relearned. TOURNAMENT 2 re-read: 56/56 screenshots, 0 sure numbers wrong, 445 names right, 0 wrong, 3 to ask. **Referee** (`bot/src/referee.js`, `logic/referee.js`, REFEREE=0 off) for events with "Run without staff" (`event.flow.auto`): no-show forfeits, one-sided/disputed scores, flipped scores, publishing clear stats, champions post. Rules: `botReferees()`. Event keeper waits 3 min after the last score before drawing finals. Vote messages name the winner. Rehearsed end to end in the emulator (`scripts/rehearsal/night.mjs`).

- **2026-12-05 (Claude):** 🔔 Pickup ping role: `bot/src/pickup-ping.js` makes a mentionable, colourless "🔔 Pickup" role (meta `pickupPingRole`); the green 🔔 button (`custom_id: pingrole`, handled in index.js) on the queue card toggles it. PICKUP_PING=0 = off. FAQ entry added.

- **2026-12-05 (Claude):** Pickup: countdown 60 s (server .env COUNTDOWN_SECONDS=60), ⏳ Need more time button on the queue card (+MORE_TIME_SECONDS 60, MORE_TIME_MAX 3, once per player), and a voted mode that needs more players holds the pop up to VOTE_HOLD_SECONDS (180) instead of popping 2v2 (`countdownDone` uses projectedMode.waitingFor). Ready check 120 s (READY_SECONDS default). FAQ entry added. Tests added.

- **2026-11-29 (Claude):** Runner-up roles: `event.runnerUpRole` (event form "Runner-up role too") gives the losing finalists "🥈 {n}x Tournament Runner-up" (`runnerUpRoleName`, `eventRunnersUp()` in rules/champions.js, bot syncWinnerRoles). On for TOURNAMENT 2 (Igg Pig) and the Launch Cup (Chikchester City): given to 10. All 48 TOURNAMENT 2 matches have stats (Impact v Frost published anyway).

- **2026-11-29 (Claude):** TOURNAMENT 2 done (HMS champions, roles given). Stats: 47/48 published (bot readings + hand entry for 4; Frost v HMS from a pop-up screenshot). Held: Impact v Frost (r6): Frost lines total 22 PTS but the saved score gives Frost 13 points (screenshot maybe from another game, or the score is wrong). UE v Igg Pig (r8): a CPU "Logan" line was named as DasDemon in Who's who, left as is. Fix: `teamOf()` (rules/stats-draft.js) also uses the event check-ins, so players whose club disbanded after a match (Oven Makers did, mid-event) keep their stats. Game UI changed (new end screen + match details look): bot reads it mostly fine, pop-up ones not.

- **2026-11-28 (Claude):** Bot **event keeper** (`bot/src/event-keeper.js`, EVENT_KEEPER=0 off): every minute, for events from 20 min before the start to 12 h after, saves the worked-out fixtures at the lock (and finals once known) and the finals opening time, so no admin needs to be online. Rules: bot may create `auto-*`/`finals-*` fixtures and change only fixturesLockedAt/groups/flow on a published upcoming event. autofix.js + schedule.js now shared with the bot. TOURNAMENT 2 break set to 5 min (via the bot account, audited); 9 clubs signed up = 36 group matches.

- **2026-11-28 (Claude):** Sign-ups close 10 min before the start, fixtures lock 5 min before (`SIGNUP_CLOSE_MINUTES`/`LOCK_MINUTES`, `signupsCloseTime()` in rules/autofix.js; firestore.rules still 10). Default break before finals 5 min (FLOW_DEFAULTS). Admin tabs now run the lock/finals jobs every minute while an event is near or running (`adminTick` in admin-sync.js), not only on page loads.

- **2026-11-28 (Claude):** Fixed players not being able to leave/join clubs or save LFT: for well-decorated profiles the player-update rule ran the long profile checks before `changedOnly`, so club moves went over Firestore's 1000-expression limit (PERMISSION_DENIED). `changedOnly` now comes first in the owner-edit branches of players and teams. Reproduced and checked on a copy of live data in the emulator (SB9 leaving red powerade, LFT, invite + accept). Rules deployed.

- **2026-11-26 (Claude):** Event winner roles: the event form has a "Winner role" section (presets in `rules/winner-role.js`: 🏆 {event} Champion, 👑 Champions, 🥇 Winner, 🏐 Cup Winner, custom). The bot (`syncWinnerRoles` in stat-roles.js) gives it to every player of the winning team once the event is decided, keeps it, and deletes roles no event uses; they sit at the top of AWARDS. MVP is now always from the winning team (`matchMvp` in rules/results.js: on match pages, careers, stats, admin saves). Count-up preset "🏆 1x / 2x / 3x Tournament Champion" (each player by titles won). Created TOURNAMENT 2 - 4v4 (Sat 28 Nov 8pm AEDT, semis + Bo5 final, count-up role) and announced it in #announcements with @Community. Hosting v109 deployed, bot uploaded.

### 2026-11-21 · Claude (owner's PC) · Award role names are just the title · bot UPLOADED, site DEPLOYED (sw v108)
- `statRoleName(stat, place, top)`: with 1st place only (STAT_ROLES_TOP=1) the role is just "Point Machine 👑", "Spike Royalty 💥", …; medal names only come back with more places. Live roles renamed. FAQ / Roles / guide wording updated.

### 2026-11-21 · Claude (owner's PC) · Match threads → #matches forum · bot UPLOADED, site DEPLOYED (sw v107)
- discord-io.js: a forum channel #matches (made next to #match-threads; MATCH_FORUM=0 = old threads; MATCH_FORUM_ID optional) with tags Live / Score in / Needs stats / Done / Event (moderated). New matches are posts whose first message is the card (`createThread(name, card, tag)` → { threadId, messageId }); matches.js `tagPost` keeps the tag in step (thread doc field `tag`); closing sets Done. Threads already open in #match-threads carry on there.
- Event reminders (event-pings.js `postFor`) go in one "📢 <event> · check-in & reminders" post per event (meta `eventPingThreads`).
- FAQ "Where are the match threads?"; #match-threads → #matches in help text. Owner said delete the old #match-threads after tonight: matches.js `retireOldChannel` deletes it once, after 4am Sydney on 22 Nov, when none of its threads is still open.

### 2026-11-21 · Claude (owner's PC) · Matches published with stats missing: re-opened and finished · rules DEPLOYED, bot UPLOADED
- matches.js `reopenShort` / `saveReopen` (+ firestore.rules branch): a published ('reviewed') match with fewer stat lines than both teams' players is re-read once (all screenshots combined) and, if that finds more lines, sent back to 'pending' with the fuller draft; lines already published are matched by identical numbers. Meta `statsReopened`. Launch Cup: 6 matches re-opened with 8 lines.
- Who's who filled in from the screenshots (owner asked; via the bot account, audited): Bong Bong Grape v red powerade, Oven Makers v Speed-O'-LightSpikez (tav's fanboy = PINK, OM - Evori = 《◇🅔🅥🅞🅡🅘◇》), Deja Vu v Impact, Speed v Igg Pig, Speed v red powerade: all 8/8, ready for "Publish all" in Stats to check.
- Igg Pig Joe Fan v Deja Vu On Crack: its screenshot is from Deja Vu v Oven Makers (wrong match); flagged so the bot asks for the right one. Its earlier published lines came from that wrong game.
- Still short (no screenshot shows the missing players): Impact v Chikchester (7), Speed v Bong Bong Grape (7), red powerade v Deja Vu (6), Chikchester v Oven Makers (6).
- Seen: in-game "home"/"away" doesn't always match the fixture (the lobby host is home); whoIsWho already tries both ways round.

### 2026-11-21 · Claude (owner's PC) · Reader: menu pop-up screenshots + combining a match's screenshots · bot UPLOADED, site DEPLOYED (sw v106)
- `bot/src/popup-layout.js`: finds the game's match-details pop-up without heading words (green home / pink away bars, number-ink row bands, the 8 rightmost number columns in game order). `ShotReader.readPopup` reads it when no end-screen table is found. Tonight's 3 pop-up shots: every number right (14 lines checked), all sure. Names on the pop-up are still unreliable (the who's who question sorts them out): tune `popupNameRect` / name ink next.
- matches.js: a short or unreadable reading also reads the match's other screenshots (up to 3) and combines them per team (`shotsFor`, `mergeReadings` in logic/reading.js, tested). READER_V 3 re-reads older failures. Nudge text and FAQ now say the pop-up works if every player is in the picture.

### 2026-11-21 · Claude (owner's PC) · Re-reads actually saved; repeat nudges · bot UPLOADED, site DEPLOYED (sw v105)
- `saveReading` dropped a re-read when an older reading of the same picture existed; it now replaces an older bot reading (v < READER_V). Chikchester City v Speed-O'-LightSpikez re-read: 8 lines, 8 placed.
- Nudges repeat every 15 min until the stats are sorted (`NUDGE_EVERY`; thread fields nudges / nudgedAt / unreadNudged); unreadable shots get "📐 That screenshot is cropped or the wrong screen" with steps (end-of-match screen, not the menu pop-up, don't crop). Threads stay open up to 12 h while stats are missing.
- Still unreadable by design: menu pop-up shots (Impact v Chikchester, Bong Bong Grape v red powerade: two cropped halves) and an instant-replay frame (red powerade v Deja Vu On Crack). Those teams are being pinged.

### 2026-11-21 · Claude (owner's PC) · Stats reader: covered "player" heading fixed · site DEPLOYED (sw v104), bot UPLOADED
- Cause: the game's lobby list (top-left) covers the left table's "player" heading on some end-of-match screenshots, so the whole home side was skipped (4 lines instead of 8). `layoutFromWords` (rules/endscreen.js, shared with the bot) now also finds a table from its "pts" + "spk" headings (name column assumed 4 columns left of pts). Checked on tonight's 6 end-screen shots: all 8 lines, numbers right, WebP = PNG.
- Bot re-reads once any older bot reading that came out short or found no table (`READER_V` 2 in logic/reading.js, `statsDraft.v`).
- Still not readable: screenshots of the game's match-details pop-up from the menu (single column, often cropped, sometimes without headings). Next job: support that layout.

### 2026-11-21 · Claude (owner's PC) · Managers can disband clubs; automatic forfeits for clubs that leave an event · rules + site DEPLOYED (sw v103), bot UPLOADED
- Club hub → Manager → "Disband the club" (type the club name): `disbandClub` in player-data.js releases everyone, the manager leaves, team → disbanded, one "disbanded" transfer news item, sign-ups to unlocked events withdrawn. Allowed during events (no move pause).
- `bot/src/withdrawals.js` (tested; AUTO_FORFEITS=0 off): every 2 min, for published upcoming events with locked fixtures, unplayed saved matches of a club that's disbanded, or (auto-fixture events) no longer in entries/teamIds, are saved as forfeits (2–0, 10–0, no stats, `autoForfeit: true`). firestore.rules: bot may create such results only when `teamWithdrawn()`. Both-gone matches are left to admins. Impact's two Launch Cup matches had already been entered by hand.
- FAQ (disbanding, forfeits), Rules, admin guide ("A club leaves mid-event") updated.

### 2026-11-21 · Claude (owner's PC) · Bot nudges for missing / unreadable screenshots · bot UPLOADED, site DEPLOYED (sw v102)
- logic/matches.js `statsNudgeDue` / `statsStillMissing` / `statsNudgeText` (tested), matches.js `nudgeStats`: in the match thread, pings both teams: "😤 Oi! no end-of-match screenshot" 5 min after the score (again at +45 min, twice max), or "🤨 I couldn't read the stats from that screenshot" once per screenshot, each with how to fix it (full-screen PNG/JPG of the end-of-match screen in the thread, or 🛠 Fix this result on the site). Threads stay open up to 3 h while stats are missing so players can post. Thread doc fields: shotNudges, shotNudgedAt, unreadNudged. FAQ answer added. First live nudges fired in the 4v4 Launch Cup.

### 2026-11-21 · Claude (owner's PC) · 🎟️ Event Player role; role clean-up list · bot UPLOADED, site DEPLOYED (sw v101)
- `bot/src/event-role.js` (tested; EVENT_ROLE=0 off): "🎟️ Event Player" (mentionable) for everyone in an upcoming/running, non-pre-launch event (club members of entered clubs, event roster incl. subs, solos), removed when they're in none (finished/cancelled, or 12 h after the start). Meta `eventRole` / `eventRoleHolders`. role-layout puts it in the TEAM section after Captain. First run: 37 given (4v4 Launch Cup).
- Useless roles DELETED on the owner's yes (2026-11-21): Players (0), Guest (0), ---Awards--- (0), Team Captain (15, replaced by Captain), 🥇Playtest Champion (4, replaced by 🏆 Pre-launch Champion), Free Agent (1), NOV 15 EVENT (17, replaced by Event Player). FAQ/Roles/guide mention Event Player.

### 2026-11-21 · Claude (owner's PC) · Check-in counts the whole roster incl. subs · site DEPLOYED (sw v100)
- Check-in panel: each team shows checked-in / roster (players + subs, up to players per game + subs, never below players per game), e.g. "4/5 ✓ ready"; "✓ ready" once players-per-game are in (matches still start then, so a missing sub can't hold a game up). Wording asks everyone incl. subs to check in; FAQ updated. A manual "check in now" reminder was posted for the 4v4 Launch Cup (16 pinged).

### 2026-11-21 · Claude (owner's PC) · Logo required, Discord event reminders, Events tabs · site DEPLOYED (sw v99), bot UPLOADED
- Club registration needs a logo (Club hub form, app-checked; the logo section is open with "required"). Staff desk cards flag "⚠️ No logo uploaded".
- `bot/src/event-pings.js` (+ logic, tested; EVENT_PINGS=0 off): in #match-threads, 24 h and 2 h before an event it pings clubs with fewer players than players per game; at the start it pings everyone to check in (or "matches are open" without check-in); 10 min in it pings whoever still hasn't checked in. Players = club members + event roster (subs included). Needs a set date and time. Meta `eventPings`.
- Check-in counter shows subs who checked in ("3/3 +1 sub").
- `sortEvents()` now returns { upcoming, past, preLaunch }: pre-launch events (even with status "upcoming") are their own group. /events has tabs Upcoming / Past / 🧪 Pre-launch (`?when=`) above the type chips; admin Home folds Past and Pre-launch events away; the bot panel still lists all.

### 2026-11-21 · Claude (owner's PC) · Players per game + subs allowed per event · site DEPLOYED (sw v97)
- Event form (Format): "Players per game" (teamSize) and new "Subs allowed" (`event.subs`, 0–8; missing = 6 − team size). Helpers in rules/events.js: `eventTeamSize`, `eventSubs`, `eventSquadMax`, `eventLineup` ("3v3 · 1 sub"), validation (tested).
- Used: event page facts, Event rules text, check-in stops a team at players + subs (staff can go over after a confirm), managers get a warning when signing up with fewer players than the game needs. FAQ (new "How many players do we need?"), Rules and admin guide updated. Tested locally end to end.

### 2026-11-21 · Claude (owner's PC) · Rest of the admin pages tidied · site DEPLOYED (sw v96)
- Requests: only sections with something waiting, with counts and a one-line tip; one "All caught up" card otherwise. Home Quick jobs: new night / tournament / add club / add player (sidebar covers the rest). Clubs & players: live search, disbanded/rejected clubs folded away, club name on player rows, "Move older pictures" moved into a Maintenance fold at the bottom. Discord bot: tabs (Pickup / Match threads / Quick fixes / Settings, `?tab=`). Stats to check, Characters: short headings. Help pages: warns when a saved own copy hides new built-in answers, with "Use the site's latest text" (saves an empty body = built-in text).
- Not done yet: admin guide wording for these pages (bot tabs, Help pages reset), result entry page (result.js) not reviewed.

### 2026-11-21 · Claude (owner's PC) · Admin UI made for people; launch reset in #transfer-news · site DEPLOYED (sw v95)
- Owner: the admin UI "is made for an AI to use". Now: **admin workspace** (`body.admin-mode`, set in app.js for section '/admin') hides the side menu, chat dock, featured/trophy cards, live pill, ticker and player bar, and uses up to 1320 px; the admin menu (`adminBar` in gate.js) is a sidebar on desktop (≥1000 px) and one swipeable row on phones, with plain names (Stats to check, Clubs & players, Discord bot, Help pages, How-to guide) and "← Back to the site".
- **Event form** (event-edit.js `detailsHtml`/`flowConfigHtml`): sections Basics / When / Format / Sign-ups / Match night / Event page with a jump bar, short checkbox labels with one-line hints, long explanations under "How it works", Published/Featured/Status moved to Basics, "Save" bar. Field names unchanged (save tested locally). "Rule config" links now say "Change".
- #transfer-news: one "🧹 Launch reset: every club cleared" post (clubs + counts, buttons). Site ticker hides moves from before the reset (`settings/prelaunchLineups.takenAt`) and shows one "Launch reset" item.
- Admin guide updated (menu names, form sections). New standing rules in AGENTS.md: help pages updated in the same change as any user-facing feature; admin pages short and human.

### 2026-11-21 · Claude (owner's PC) · Pre-launch champions: profile Honours + Discord role · site DEPLOYED (sw v94), bot UPLOADED
- `public/js/rules/champions.js` (shared with the bot, tested): an event's champions = players with a stat line for the 1st-place team (rules/podium.js) or on its event roster. Pre-launch winners: Chikchester City (DEMO EXHIBITION NIGHT: spec, xing, zuza, AOE Salmonella) and Unprotected Sets (3v3 elimination tournament: zapdis, Spoody, d wataa).
- Player pages: "🏆 Honours" side card for every event they won (pre-launch ones say "Pre-launch champion").
- Bot (stat-roles.js `syncChampions`, tested): "🏆 Pre-launch Champion" role (no colour, meta `championRole` / `championHolders`), given to all 7; role-layout puts it at the top of the AWARDS section. The hand-made "🥇Playtest Champion" role is untouched.

### 2026-11-21 · Claude (owner's PC) · Launch club reset (button) + Pre-launch line-ups + launch announcement · site DEPLOYED (sw v92)
- /admin/people: "🚀 Launch reset: clear all clubs" (type CONFIRM). `launchClearClubs` in admin-data.js saves `settings/prelaunchLineups` (every approved club: name, colours, logo, manager, players) once, then disbands every approved club (kept for results; names reusable) and sets every player's teamId to null. No per-player transfer news. **Pressed by the owner 2026-11-21:** 25 line-ups (93 players) saved, all clubs disbanded; the bot removed the club roles and Captain from everyone. Admin home also shows a big 🚀 card linking to it while any club is active.
- /teams?view=prelaunch: "🧪 Pre-launch line-ups" chip (only once the snapshot exists): team cards with the saved line-ups (current pictures), no join buttons.
- Launch announcement posted in #i-love-jvowebapp (fresh start, new Stats page, FAQ/Roles, Discord colours/sections, 1st-only awards, #transfer-news, pickup AFK).

### 2026-11-21 · Claude (owner's PC) · Pickup Elo + 1v1 RP reset for launch · rules + site DEPLOYED (sw v91), bot UPLOADED
- `FirestoreStore.resetRatings` (tested), run once at bot start (meta `ratingsReset = 'launch-2026-11-21'`): copied all 29 pickupRatings to `pickupMeta/prelaunchElo` and all 4 rankedRatings to `pickupMeta/prelaunchRP` ({ ratings: { discordId: record } }), then deleted the rating docs (firestore.rules: bot may delete them). Everyone is back at 1000. Game history (pickupGames/rankedGames) is kept; game numbers carry on.
- /pickup: collapsible "🧪 Pre-launch ratings" (Elo + RP) from those docs (`loadPrelaunchRatings` in data.js). FAQ pickup answer mentions it.

### 2026-11-21 · Claude (owner's PC) · Launch reset (pre-launch archive), staff desk, leave messages, 1st-only award roles, pickup AFK checks · rules + site DEPLOYED (sw v90), bot UPLOADED
- **Pre-launch archive:** `public/js/rules/eras.js` (shared with the bot): events dated (or, if TBD, made) before 21 Nov 2026 00:00 Sydney (`LAUNCH_AT`) are pre-launch; `event.era = 'live'|'pre-launch'` overrides. Live stats (Stats page, careers, levels/badges, bottom bar, Home leaders, Teams list, awards + Discord award roles) use `liveBundles`; /stats has a **🧪 Pre-launch stats** view (`?event=prelaunch` or a pre-launch event id) and a "Fresh start" panel until post-launch stats exist; player pages show a collapsible Pre-launch stats box. Nothing was deleted. Event pages still show their own stats.
- **Award roles 1st place only:** STAT_ROLES_TOP default 1; the bot deleted its 16 2nd/3rd roles; holders were cleared (no live stats yet). Site award cards still show 1st–3rd.
- **#transfer-hub → #transfer-news** (renamed on start). **Leave messages:** Club hub leave form has an optional message (≤200, slur-checked; firestore.rules `note` on transfers), shown in the ticker and quoted under the Discord post.
- **#staff-desk** (`bot/src/staff-desk.js` + logic, tested; STAFF_DESK=0 off): staff-only channel in the Staff category; every 90 s cards for pending clubs (✅ approve incl. founder + invites + founded news / ❌ decline), pending characters (✅/❌), open result fixes (✅ use the fix's score / ❌ close) and a stats-waiting count (link). Buttons need Staff; the bot writes with new narrow `isPickupBot()` rule branches (teams, players, transfers 'founded', offers, characters, corrections, results) plus audit entries naming the staff member. Not yet exercised live (nothing was waiting at upload).
- **Pickup AFK checks:** after PICKUP_AFK_MINUTES (30) in the queue, a ping in #pickup-chat with "✋ I'm here"; no answer in PICKUP_AFK_SECONDS (120) = removed. Voting, answering or being picked counts as active. Both timings on the /admin/bot panel.

### 2026-11-21 · Claude (owner's PC) · Discord: TEAM / AWARDS divider roles, #transfer-hub · bot UPLOADED
- `bot/src/role-layout.js` (+ logic/role-layout.js, tested; ROLE_LAYOUT=0 = off): every 5 min (first run 90 s after start) keeps one order under the bot's role: ━━ TEAM ━━ divider, club roles, Captain, ━━ AWARDS ━━ divider, award roles (1sts, 2nds, 3rds); everything else below in its old order. Dividers (meta `dividerRoles`) are given to anyone with a role in their section. Club/stat roles no longer order themselves when this is on.
- `bot/src/transfer-hub.js` (+ logic/transfer-hub.js, tested; TRANSFER_HUB=0 = off, TRANSFER_HUB_CHANNEL_ID optional): #transfer-hub (made after #i-love-jvowebapp; everyone can read + react, nobody but the bot can post, attach, embed or make threads). Polls `transfers` every 60 s; one embed per move (club colour, logo, player picture, links). First run posted the last 8; meta `transferHub`.
- Role clean-up candidates (not deleted, waiting on the owner): Players (0 members), Guest (0), ---Awards--- (0), Team Captain (15, replaced by the bot's Captain), Free Agent (1), NOV 15 EVENT (17).

### 2026-11-21 · Claude (owner's PC) · Stats search + Compare, FAQ rewrite, Roles guide, Admin guide · site DEPLOYED (sw v89)
- /stats: a search box (live filter on Players and Teams, `?q=`, kept when sorting; Enter on Overview opens Players) and a **⚖️ Compare** tab (`?tab=compare&a=&b=`: stat-by-stat tug-of-war bars, "stats ahead" score, head to head and played together, Swap). `compareHtml` + `mount` in pages/stats.js.
- /help: FAQ rewritten (events, check-in, clubs, results/fixes, awards & roles, pickup) with jump links; rules are general and point to each event's 📜 Event rules (team size etc. per event); new **🧭 Roles** tab (`DEFAULT_ROLES` in help-defaults.js: who does what, Discord roles, before/during/after for players, managers, staff). Live site had no saved FAQ/rules, so the new defaults show.
- **/admin/guide** (pages/admin/guide.js, admins only, in the admin bar and Quick jobs): every admin job step by step, searchable.

### 2026-11-21 · Claude (owner's PC) · Stats page redone: Overview / Players / Teams · site DEPLOYED (sw v88)
- /stats keeps the Last event / All time / Archived views and adds tabs (`?tab=`): ✨ Overview (6 headline tiles incl. points per set and "went the distance", award holders on Last event or leaders elsewhere with ties capped at 3 + "more tied", 🔥 single-match records per stat linking to the match, ⚡ points-per-set top 5, 🛡️ top 4 teams), 👤 Players (full table + team filter `?team=`), 🛡️ Teams (W–L, sets, points, stat totals or per set, sortable, each team's top scorer). All in `pages/stats.js`; styles at the end of app.css.

### 2026-11-21 · Claude (owner's PC) · Club colours on names, award roles = last event, Stats views · site DEPLOYED (sw v87), bot UPLOADED
- Discord names now show the club colour: club roles sit as one block right under the bot's role (`raiseClubs` in club-roles.js, checked every 5 min; `raiseRoles` in discord-io.js re-numbers everything under the bot in one call). Award roles (🥇🥈🥉) have no colour and no icon (`STAT_ROLE_LOOK` 5). Black clubs (#000000 = "no colour" on Discord) show dark grey #3b3b3b; a club with no colour uses its page theme colour (`clubColor`).
- Club logos after names: built (`applyIcons`, logo → 128 px PNG via sharp, meta `clubRoleIcons`) but only switches on when the server has ROLE_ICONS = boost level 2 (7 boosts). Now level 1 (5 boosts), so it waits.
- Award roles + Stats award cards come from the LAST EVENT WITH STATS (`awardEvent` = `latestStatsEvent` in rules/award-event.js); a newer event's first stats replace everyone's award roles. (Before: waited for the next event to be complete.)
- /stats has three views: 🔥 Last event (default, with the award cards), 🌏 All time (`?event=all`), 🗄️ Archived (`?event=archived` or an older event id, with a picker).
- Staff members keep the Staff colour (that role is above the bot, it can't move it).

### 2026-11-18 · Claude (owner's PC) · Discord Staff role = site admin, automatically · rules DEPLOYED, bot UPLOADED
- `bot/src/staff-admins.js` (tested): every 5 min, at start and when a member's roles change, everyone with a STAFF_ROLE_IDS role (the "Staff" role) gets `admins/discord:<id>` { discord: true, source: 'staff-role', name, discordId }; losing the role removes it. Hand-made /admins entries (no source) are never touched; a failed/empty member read removes nobody. Needs the Server Members intent (already on). `STAFF_ADMINS=0` turns it off.
- firestore.rules: the bot (isPickupBot) can read /admins and create/update/delete only 'staff-role' Discord entries. Live: Botty Binz was added on start; Volkaineo, changeman, Jum and sydress already had hand-made entries.

### 2026-10-26 · Claude (owner's PC) · Grand Final + "if needed" reset · site (v86) DEPLOYED
- Owner: "finals 1 and finals 2?" looked broken (two equal "To play" finals). The Grand Final section now shows the first as **Grand Final** (big gold) and the second as **Grand Final reset (if needed)**, greyed and dashed, "Only played if <lower team> win the Grand Final". It turns big if the lower team wins the first, or says "Not needed" if the upper team does. Champion: the upper team winning the Grand Final ends it; otherwise the reset's winner. Checked live.

### 2026-10-26 · Claude (owner's PC) · bracket fix: "FINALS" labels · site (v85) DEPLOYED
- Live bug: with the admin's bracket switched on (double), all 17 matches showed in "Upper Round 1". Cause: the last two matches are labelled "FINALS" / "FINALS 2", so the plain-number reading didn't apply. Now labels with final / reset / decider are allowed among numbers (`finalish`, `numberedStyle`), and a rematch of the Grand Final pair is the Grand Final Reset. Tested; checked live: Upper R1-2, Upper Semi-finals, Upper Final, Lower R1-4, Lower Final, Grand Final (FINALS + FINALS 2).

### 2026-10-26 · Claude (owner's PC) · bracket follows tonight's real double elimination · site (v84) DEPLOYED
- Tonight's "3v3 elimination tournament!!" is double elimination with plain-number labels (17 matches). `elimBracket({ outcome })` now tells from the results: a team that already lost playing again = double; two unbeaten teams = upper, two with a loss = lower, unbeaten v one loss = Grand Final (then Reset). Rounds follow each team's path (a match is one round after its teams' last round in that bracket), not creation order, and are listed in number order. Tested.
- Double drawing names Upper Semi-finals / Upper Final / Lower Final, and always shows the Grand Final (big gold) with whoever is known (tonight: Unprotected Sets v TBD) until it's made.
- Checked with tonight's live data drawn locally (nothing saved). The live event still shows no bracket until the admin switches "Bracket on the event page" on (single or double: either way it draws double from the results).

### 2026-10-26 · Claude (owner's PC) · bracket: byes shown, finals emphasised · site (v83) DEPLOYED
- Byes nobody saved are worked out: a team in an upper round that didn't play the round before gets a bye card there (`elimBracket`, tested). Each round counts the teams it should have (round 1 = all event teams; later = winners + byes of the round before), so a round with an odd team isn't mistaken for the Final; teams already through but not drawn show by name (bye card / next round), the rest "TBD".
- Plain "Round N" rounds are named by teams left: Quarter-finals (8), Semi-finals (4, silver header), Final (2: gold banner, trophy, big gold card, wider column). Champion banner bigger.
- The bracket stacks one round under another whenever its own box is under 680px wide (container query), so names are never squashed; side by side on wide screens. Still never scrolls sideways.

### 2026-10-26 · Claude (owner's PC) · elimination bracket redone: no sideways scroll, clearer · site (v82) DEPLOYED
- Owner said the bracket was terrible. `elimBracketHtml` (parts.js) now uses its own `.eb` grid: rounds side by side when they fit (equal columns, never wider than the page), stacked one under another on narrow screens. Each round has a header ("1/3 played · winners → Round 2", "winner is champion 🏆"); each match card says ✓ Final score / Score being checked / To play, ticks the winner and fades the loser; byes say "Goes straight through → to <next round>"; rounds not drawn yet show teams already through (e.g. a round 1 winner) and TBD for the rest. Champion banner on top. Double: Upper (lose once → lower), Lower (lose → out), Grand Final, each explained. "Swipe" hints removed. Checked desktop and phone (no horizontal scroll).

### 2026-10-26 · Claude (owner's PC) · "Publish with no stats" · site (v81) DEPLOYED
- /admin/stats: every match not in "Ready to publish" has **Publish with no stats** (confirm first): keeps the score, saves no player lines (nobody's totals change, as if 0), `statsStatus: 'reviewed', noStats: true`, MVP cleared. It drops off the waiting list, the admin bell and the bot's reading. The match page says "No stats for this match"; fixture rows show a ➖ No stats badge (`statsState` 'none'). Stats can still be added later with Edit (that save drops `noStats`). Tested locally.

### 2026-10-26 · Claude (owner's PC) · elimination brackets drawn on the event + Fixtures pages · site (v80) DEPLOYED
- `elimBracketHtml(b)` (pages/parts.js) draws hand-made brackets in the same dark "finals" style: **single** = a column per round (bye cards, dashed), TBD columns for rounds still to come out to the Final, trophy + champion; **double** = ⬆️ Upper bracket, ⬇️ Lower bracket, 🏆 Grand Final (+ reset) with champion. On the event page ("Bracket" section) and the Fixtures page's 🏆 Groups & bracket view.
- Which events: `elimView()` (rules/elim-fill.js): `event.bracketView` single/double/off, or automatic (Upper/Lower labels = double; elimination round labels or saved byes = single). Admin switch "Bracket on the event page" in the 🪄 box (saved straight away). Tonight's event is plain-numbered with no saved byes, so it needs the switch set to "Show as single elimination"; its rounds read correctly (Round 1 = 1-4, Round 2 = 5, 6, 8 with Chikchester City and Orchids).

### 2026-10-26 · Claude (owner's PC) · stats reader: lines per side = team size · site (v79) DEPLOYED, bot UPLOADED
- The bot (`stats-read.js read(buf, { maxRows })`, called with the event's `teamSize`) and the site's reader (`readEndScreen({ maxRows })` from stats-reader.js) look for at most team-size lines per side (3v3 = 3, so 6 lines, never 8); the bot also drops any extra lines before saving a reading. Tonight's 4 results were already reviewed with 6 lines each.

### 2026-10-26 · Claude (owner's PC) · fill box redone (admin said it was broken) · site (v78) DEPLOYED
- The 🪄 box is now 3 numbered steps: bracket type, "Who gets a bye in Round N?" chips, the button; the explanation is folded under "How it works". The confirm says plainly what it will save ("This adds 1 new match…" / "This saves the byes (no new matches)… OK to save?"). The admin's screenshot ("…get round labels") was the old cached version (v76); v78 forces the refresh.
- Logic: teams with a bye can't be in that round, so two bye teams put against each other by hand count as the next round (tested).
- Paused at the owner's request: drawing single/double elimination brackets on the event and Fixtures pages (`elimView` / `elimBracket` in rules/elim-fill.js are written and tested; the drawing isn't).

### 2026-10-26 · Claude (owner's PC) · elimination fill: byes + keeps the admin's numbering · site (v77) DEPLOYED
- Admin feedback: wanted Orchids and Chikchester City on byes, and their own numbered labels kept. Now: never renames matches; with plain-number labels new matches carry on the numbers (5, 6, …) and rounds are told apart by order (a new round starts when a team plays again). The box lists the teams not in a match yet in the current round with "bye" tick boxes; ticked teams go through (saved as `event.elimByes` { round: [teamIds] }), an odd one out also gets a bye. Double elimination needs round names (it says so with plain numbers).
- Dry run on tonight's event: ticking Orchids + Chikchester City adds no matches and saves both byes; after round 1 it makes round 2 from the 4 winners + 2 byes (3 matches, numbered 5-7).

### 2026-10-26 · Claude (owner's PC) · single / double elimination: round labels + "Fill in the next matches" · site (v76) DEPLOYED
- Admin fixture form: a **Round** picker (Single elimination: Round 1-3, Round of 16, Quarter-final, Semi-final, 3rd place match, Final; Double: Upper Round 1-4 / Semi-final / Final, Lower Round 1-6 / Semi-final / Final, Grand Final, Grand Final Reset) that fills the label as "<round> · Match n" (`rules/bracket-labels.js`, tested). Fixture lists head each of these rounds (`roundName` in parts.js).
- Fixtures tab (events with automatic fixtures off): **🪄 Elimination bracket** box, Single/Double + "Fill in the next matches" (`rules/elim-fill.js`, tested): keeps the matches already made (plain-number labels count as round 1 and get round labels), pairs teams not yet in the current round (bye for an odd one), next round from winners once a round has all its scores; double also builds the lower bracket (upper losers drop down) and the Grand Final / Reset. Confirm lists what it adds. For tonight's "3v3 elimination tournament!!" (10 clubs, 4 hand-made matches) it adds Round 1 · Match 5 (Chikchester City v Orchids).
- Bracket views (`bracketHtml`) still only draw automatic knockouts; hand-made elimination rounds show as headed lists.

### 2026-10-26 · Claude (owner's PC) · stats per event + rotating awards; once-per-event check-in · site (v75) + rules DEPLOYED, bot UPLOADED
- **Stats per event:** /stats opens on the newest event with stats; "All events combined" is a choice (`?event=all`). Award holders (cards + the bot's 1st/2nd/3rd roles) come from the **award event** = the newest completed event (admin marked finished, or podium decided), held until the next event completes, then rotate (`rules/award-event.js`, tested; shared with the bot, which now reads each event's fixtures too and logs "[stat roles] awards now come from …", meta `statRoleEvent`). Live: DEMO EXHIBITION NIGHT holds them.
- **Check-in (replaces per-match ready-up, `flow.readyUp` events only):** players check in ONCE per event (`events/{e}/checkins/{playerId}`, from the event page or any of their match pages). A match opens when `readyCount` (default team size) of each team have checked in (club, or the event roster for mix teams). Staff (admins) see every squad on the event page with "Check in for them" / undo (`by: 'staff'`, `staffName`), and "start this match now" stays. Rules: player creates own (current club), admin creates/updates stamped, own/admin delete. Bell: one "Check in for <event>" reminder until done. Bot watches `checkins` + `rosters` instead of `ready`. Old `ready` docs are ignored.
- Tonight's "3v3 elimination tournament!!" has ready-up off, so it's not affected.
- Announcement posted by the bot in #i-love-jvowebapp (messages 1564188975957147662, 1564188979257942130): everything since the 2026-10-24 update (stats per event, 1st/2nd/3rd awards, check-in, result fixes, My matches, random teams, #pickup-results / #pickup-chat, fewer left out, character approval).

### 2026-10-26 · Claude (owner's PC) · #pickup queue card stays at the bottom · bot UPLOADED
- The bot checks #pickup every 30 s and right after posting a "ready check cancelled" notice: if the queue card isn't the newest message (a notice or a player's message under it), it posts it again at the bottom (`keepCardAtBottom`, `armCardWatch`, `io.latestMessageId`). On start it edits the card if it's already the newest, so restarts don't mark #pickup unread for nothing. Checked live: card moved back under two cancel notices.
- Players can still type in #pickup (no @everyone send block); each message there makes the card jump back under it within 30 s.

### 2026-10-26 · Claude (owner's PC) · pickup: queued players get games · bot UPLOADED
- Mode choice leaves the fewest players without a game (`stranded`/`leastStranded` in logic/modes.js, tested): random modes and vote ties only pick modes that let everyone else still make a game (7 queued -> 3v3, not 2v2 leaving 3; 9 -> 2v2 or 4v4; 10 -> 2v2/3v3/5v5). A clear vote winner is still played. The queue card / site "random from" shows only those modes.
- A ready check that can't be filled (no-shows, nobody to replace them) now plays the biggest smaller mode with the players who came (longest-waiting first; channels renamed; extras back to the front of the queue) instead of cancelling (`shrinkMatch`). No-shows are still dropped from the queue. Only cancels when fewer came than the smallest mode.
- Why: on 2026-10-25 a 4v4 check was cancelled and all 8 were dropped from the queue (joins possibly missed; fixed earlier that day by looking in the channel).

### 2026-10-25 · Claude (owner's PC) · Bot panel: Pickup section · site (v74) + rules DEPLOYED, bot UPLOADED
- /admin/bot → 🏐 Pickup (live from `pickupMeta/live`): start a game now (mode or votes/random), getting ready (ready checks + drafts, Cancel = everyone back in the queue), games on (Team 1 won / Team 2 won / Cancel game), queue (Take off), recent games (Change result; old Elo undone). Each is a `botCommands` action (pickupStart / pickupCancelMatch / pickupResult / pickupRemove) run through the same code as `/pickup` admin commands (new subs `cancelmatch`, `remove`); results are logged with the admin's name. Buttons are off while the bot is offline. `liveState().matches` now has `id`.

### 2026-10-25 · Claude (owner's PC) · pickup: ready checks that run at the same time · bot UPLOADED
- Live log 12:47–12:48: a 4v4 check and a 2v2 check overlapped; the 2v2 drafted, the 4v4 was cancelled with all 8 marked "didn't join". Couldn't prove from logs whether joins were missed; the fake-Discord test of two overlapping checks passes.
- Fix: the bot no longer relies only on Discord's join events. Every 5 s during a check, on each join, and before dropping anyone at time-up, it looks at who is really in the ready-up channel (`io.membersIn`, `syncLobby`, `armSweep`). Each join is logged ("4v4 ready check: X joined (5/8)") so a next failure shows what happened. Two checks of the same mode get numbered channels ("ready up · 2v2 #2", "#ready-up-2v2-2").

### 2026-10-25 · Claude (owner's PC) · #pickup-chat · bot UPLOADED
- The bot made **#pickup-chat** just under #pickup (same category, same permissions as the category) where players can talk; #pickup stays bot-only. The queue card says "💬 Chat with other players in #pickup-chat". `PICKUP_CHAT_CHANNEL_ID` picks another channel, `PICKUP_CHAT=0` turns it off. Discord only (the owner chose no site chat).

### 2026-10-25 · Claude (owner's PC) · Bot control panel (/admin/bot) + match threads per event · site (v73) + rules DEPLOYED, bot UPLOADED
- **/admin/bot** (admin bar 🤖 Bot): status (online / last heard / counts / what's running), 🧵 match threads by event (Threads on switch = `event.matchThreads`, missing = on; 🧹 Clear threads deletes that event's Discord threads, site scores stay), ⚡ quick actions (check threads now, sync roles, repost queue cards, close all threads, restart), 📜 recent actions with the bot's result, 🔌 switches (match threads, read stats, 1v1, award roles, club roles, characters, welcomes; saving restarts the bot), ⏱️ timings (reminders, thread close, ready/pick seconds; live).
- Bot `src/control.js` (tested): reads `botControl/settings` at start (on top of .env; .env decides what's possible) and live; runs `botCommands`; sends `botControl/status` every 5 min. Rules: settings/commands admin-only writes, status/results bot-only, all public read. Event form Rule config has the same "Discord match threads" switch.
- Checked locally: page, admin saves allowed by rules, the bot module against the emulator ran a waiting command, applied a timing live and showed Online.

### 2026-10-25 · Claude (owner's PC) · #pickup-results · bot UPLOADED
- Pickup result summaries (teams, winner, Elo changes, admin corrections) now go to a read-only **#pickup-results** (made by the bot next to #pickup on 2026-10-25, id 1563892932707090456; found again by name after restarts). #pickup no longer gets a result post or a re-posted queue card after each game. `PICKUP_RESULTS_CHANNEL_ID` picks another channel; `PICKUP_RESULTS=0` puts them back in #pickup.

### 2026-10-25 · Claude (owner's PC) · pickup: vote for random teams · site (v72) + rules DEPLOYED, bot UPLOADED
- Queue card has a third menu "How should teams be made?" (🧢 captains draft / 🎲 random teams); the site's /pickup has the same toggle (`pickupSignups.random`, bool; rules allow the player to change `vote` and `random` only). If more than half of a popped game's players voted random, there's no draft: teams are shuffled (`logic/random-teams.js`, tested) and the game card says 🎲 Random teams.
- Draft card has a "🎲 Random teams (x/need)" button for players in the draft; reaching more than half ends the draft and shuffles everyone except the two captains (they stay captains to report the result).

### 2026-10-25 · Claude (owner's PC) · result fixes, My matches, 1st/2nd/3rd awards, friendlier admin home · site (v71) + rules DEPLOYED, bot UPLOADED
- **Result fixes** (`rules/corrections.js`, tested; `pages/fix-result.js`): once a score is in, a player/captain on either team presses "🛠 Fix this result" on the match page: the right set scores, missing screenshots and/or a note. Saved as `events/{e}/corrections/{fixtureId}__{playerId}` (new, nothing to migrate). Same new score from both teams = the score changes straight away (rules `agreedCorrection`: only `sets`/`correctedBy` change, forfeits admin-only); the other team gets a bell item and a one-tap "✓ Yes, that's right". Everything else goes to admins: Requests "🛠 Result fixes from players" (Open / Done), admin bell, admin result page panel ("Use this score"; fix screenshots join "Read stats"); saving the result closes the match's fixes.
- **/matches "My matches"** for players and managers: Report now, Needs a fix? (other team sent a fix, add screenshot), Still to play, Results in. Linked from the Club hub and Me page.
- **Stat sheets** (admin result page): each team's name dropdowns list only that team's players (squad + event roster + its lines); "Someone else… (show every player)" opens the full list. The screenshot reader's dropdown is grouped by team.
- **Awards 1st/2nd/3rd:** the bot's stat roles are now three per stat ("🥇 1st · Spike Royalty 💥", 🥈 2nd, 🥉 3rd; 24 roles); the old Top 3 role becomes the 1st place one (renamed, keys `pts` → `pts:1`). Ties share a place. Stats page cards say 1st / 2nd / 3rd. The bot orders them all 1sts, then 2nds, then 3rds (`orderRoles`), so a name's colour comes from the best place.
- **Admin home** reworked: "Hi <name> 👋", a Needs you list (each to-do says what, how many, where), Quick jobs buttons, then events (Public / Draft (hidden)). Admin bar has icons and a hint on hover.
- Checked locally: two pretend players fixed a score end to end, a one-sided change is refused by the rules, admin save closes fixes, dropdowns limited, Stats cards, phone width.

### 2026-10-25 · Claude (owner's PC) · #pickup / #1v1-queue no longer unread after restarts · bot UPLOADED
- Both queue cards were deleted and reposted on every bot start (`repost: true` in `Pickup.start()` / `Ranked.start()`), so the channels showed unread after each upload. Now the existing card is edited (a new one only if it was deleted). Checked live after the upload: same message ids, edited, no new message. #pickup still gets new messages for real activity (game results, the card moving under a finished draft).

### 2026-10-25 · Claude (owner's PC) · character approvals + admin page · site (v70) + rules + bot DEPLOYED
- **/admin/characters** (admin bar → Characters): Waiting for approval (Approve / Deny), On the court (Remove), Removed or denied (Put back). New bot characters are `pending` until approved (rules: bot creates pending only; admins change `status`). Hand-made ones hidden via `settings/characters.hidden`. Admin bell: "New character to approve".
- Bot: ⏳ on new posts, ✅ when approved, 🚫 when denied (`charactersShown` meta). Older bot characters (no status) stay live.
- Character button: couldn't reproduce it failing on v69 (fresh load, redraws, back/forward, phone/laptop/wide all fine). Fixed: on phones the 🏆 Champions tab sat on top of the open character menu; it now hides while the menu is open.
- Tests: site 237 incl. bot 89 pass. Checked locally: approve/deny/remove/put back, court list follows.

### 2026-10-25 · Claude (partner's PC) · pages keep their place · site DEPLOYED (cache v69)
- Checked live on the admin event page: fixture Edit opens in place, back from a result returns to the same spot, live redraws keep the scroll.
- Back links no longer say "(1) …" (the bell's unread count was in the title); checked live.
- `app.js`: `refresh()` after a save now redraws in place (no loading placeholder), keeping the scroll and opened `<details>`; live redraws keep them too. Going back (back link, Esc, browser back, breadcrumbs) returns to where you were on that page (`scrollMemo`, `history.scrollRestoration = 'manual'`). Opening a new page still starts at the top.

### 2026-10-25 · Claude (partner's PC) · stats publishing rework + fraud flags (NOT deployed / uploaded yet)
- `/admin/stats`: Ready to publish (one click for all), Check before publishing (🚩 warnings, publish anyway or Edit), Waiting. Edit page unchanged.
- Warnings (`rules/stat-checks.js`): unusually high numbers for the sets played, team PTS more than the team won, numbers changed by a captain/the player (shows what changed), hand-named lines that don't look like the player. On the 40 saved matches only 1–3 would have been flagged.
- Bot: fixing a line in Discord now keeps the screenshot's numbers (`readStats`) and who did it (`editedAs`). Needs a bot upload with the site deploy (cache v67).

### 2026-10-25 · Claude (partner's PC) · saved stats corrected, announcement posted
- `scripts/ocr-lab/fixes.mjs` compares every saved result with the bot's reading (a line counts only when its name and its numbers agree). Fixed on the admin result pages (audit-logged): 16 numbers (6/9 saved as 0, all checked by eye) and 9 missing lines (dangib, Gwoncc, jac0 ×2 each; Zay🤍, ﾒIsshinﾒ, ladis washerum). Re-run afterwards: 0 left to fix.
- Not fixed (need a person): lines "Dolly" (WTD, 4 matches), "Oli" and "Ma" (Morioh), "Ingenious" (SFC) match no profile; Volkaineo's line in ORC v PRAWN has rec/set cut off; HFD v SOTB has a screenshot from another match attached.
- Bot posted the findings in #announcements (message 1563539268163342409).

### 2026-10-25 · Claude (partner's PC) · the bot reads stats screenshots · site DEPLOYED (cache v66) + bot UPLOADED
- Bot: `stats-read.js` + `logic/reading.js` read each thread match's screenshot as soon as its score is in and save the draft; who's who and "check your stats" follow as before. Names are placed by team side, text and name pictures; unclear ones are left for who's who (never guessed). Pictures learned from confirmed/answered lines (`pickupMeta/namePrints`, already writable by the bot).
- Bot needs `tesseract.js` (in bot/package.json; downloads its English data into `bot/data/` on first read). New `READ_STATS=0` turns it off.
- Site: `botReadsStats` stops admin browsers reading in the background (cache v66). Needs a hosting deploy at the same time as the bot upload.
- End-to-end on the lab's 48 readable screenshots: 384 lines, 3040 numbers identical to the eye-checked lab reading (3 unsure), names 0 wrong (321 placed with no stored pictures, 350 with).
- Only matches with a Discord thread are read by the bot; others can still be read by hand on the admin result page.

### 2026-10-25 · Claude (partner's PC) · stats reader lab (not deployed, nothing on the site changed yet)
- `scripts/ocr-lab/` tests readers on every match with screenshots + saved stats (40 matches, 50 screenshots; downloads go to `/ocr-lab/`, git-ignored). Saved stats aren't fully trusted (confirmed in a hurry), so differences were checked by eye (`checked.json`).
- **Numbers:** new `rules/glyphs.js` matches each digit against the game's own digits (learned only where the old reader AND the saved stats agree, outliers dropped). On 3040 cells: 0 silent mistakes, 4 marked unsure (2 under the "hide" overlay). The old Tesseract reader got at least 7 wrong (6/9 read as 0), and those mistakes are in some saved results.
- **Names:** `rules/namepics.js` finds just the name (top line, stops before badges, above the title pill) and keeps a "picture" of it; `rules/whois.js` combines side (each table is one team), text, picture and elimination. 346/354 lines (97.7%) placed automatically, 0 wrong, 8 left to ask (in-game names unlike site names).
- Next: move this into the bot (reads thread screenshots, fills the stats draft, asks who's who only for the rest).

### 2026-10-25 · Claude (partner's PC) · Zapdis's character
- Why it never showed: Zapdis's picture (posted twice) is on a near-black background (12,12,14), so it was set aside by hand (`skipped.json` / `skipped.txt`) and the bot's cut-out refused dark backgrounds.
- `logic/cutout.js` now handles a **flat** near-black background: only pixels within 5 of it are cut (the outlines are 13,13,20, 8 away), pockets between the legs too, dark clothes kept; uneven dark backgrounds are still refused. Loose specks under 0.3% of the picture are dropped (a stray mark had stretched the box). Tested (`cutout.test.mjs`) and checked on the real picture.
- Took both posts off the skipped lists; the bot adds it on its next 5-minute check (the second post is a repeat).
- Other pictures set aside for a dark background stay skipped until they're taken off those lists too.

### 2026-10-25 · Claude (owner's PC) · changelog posted, character ❌ fix · bot UPLOADED
- The bot posted the 3-part changelog in #i-love-jvowebapp (owner's go-ahead). CHANGELOG.md entry 2026-10-25 = what was posted.
- #in-game-characters: 50 pictures. 16 from the channel on the site (+ the original 19 = 37 selectable now, 3 added by the bot), 32 set aside by hand (20 repeats, 12 not a single character), all accounted for.
- Fix: only a **staff** ❌ stops the bot adding a new picture (it skipped chimken__'s because of a joke ❌ from a non-staff member); pictures skipped by the old rule are looked at again. Bot added chimken__'s and spoopyuwu's after the upload.

### 2026-10-25 · Claude (owner's PC) · changelog
- `CHANGELOG.md` started: the 2026-10-25 entry covers everything since the last Discord changelog (#i-love-jvowebapp, 2026-10-22 13:58 UTC). Discord-ready 3-part text in `exports/` (git-ignored). Next changelog: everything after this entry.

### 2026-10-25 · Claude (owner's PC) · new characters not showing for returning visitors · site DEPLOYED (cache v65)
- Cause: `firebase.json` caches `/images/**` for 7 days, and `images/characters/list.json` is under it, so browsers kept the old 19-character list. Fix: `/images/**/*.json` is `no-cache`, and characters.js fetches the list with `cache: 'no-cache'`. Checked live in a browser that had the old list: picker now 34 (15 new), picking a new one works.

### 2026-10-25 · Claude (owner's PC) · trophy card visual fixes · site DEPLOYED (cache v64)
- Logo flicker (square ↔ circle): the trophy card was rebuilt on every live redraw, reloading the logos. Now rebuilt only when its content changes (`el.dataset.html`); clicks handled once on the card. Trophy logos are rounded squares.
- Card moved clear of the chat tab (right: 56px; phones 50px; wide screens 64px under FEATURED!).
- Characters' feet no longer slide while swaying: centred with the `translate` property (applies after rotate/scale) instead of `transform: translateX(-50%)`.

### 2026-10-25 · Claude (owner's PC) · gentle character sway, trophies · site DEPLOYED (cache v63)
- Characters: the hop is gone (owner: too much); now a slow idle sway (`char-idle`: small lean + breath, 3.2 s).
- Trophy announcement on the right (latest podium; live shows DEMO EXHIBITION NIGHT: Chikchester City champions). 3rd is shared by the semi-final losers until a 3rd place result exists. Team pages: Trophy cabinet; Teams tab: trophy icons. Logic `rules/podium.js` (4 tests). Tests 215 pass.

### 2026-10-25 · Claude (owner's PC) · characters added by the bot automatically · site + rules + storage rules + bot DEPLOYED (cache v62)
- Bot `CHARACTERS=1` (server `.env`): watches #in-game-characters every 5 min, cuts out new pictures, skips screenshots/cards/black backgrounds/repeats, uploads to the site, ✅ on the post; deleted post or staff ❌ = taken off. Started fine (`[characters] watching #in-game-characters every 5 min`).
- All current pictures were already handled (127 messages, 47 pictures: 15 on the court, 32 set aside). The checks agree with the hand sorting on all 47; repeats fingerprint ≤6 vs new ≥16 (limit 10).
- Cut-out checked on the server (sharp loads, real picture cuts). **Not yet seen live:** an actual new post going through upload → ✅ → on the court.
- Tests: site 206 + bot 82 (cutout, characters) pass.

### 2026-10-25 · Claude (owner's PC) · characters from Discord + hop · site DEPLOYED (cache v61)
- `scripts/fetch-characters.mjs` pulled 47 pictures from #in-game-characters: 15 new characters added (34 on the court now). Skipped 32: 19 repeats of characters already there, in-game screenshots, 2 player cards, a photo, and one on a black background (cut-out ate its outlines). Skipped names in `art-src/community/skipped.txt`.
- Characters hop like in the game (squash/stretch, shadow shrinks in the air).
- (Automated later the same day: see the bot entry above.)

### 2026-10-25 · Claude (owner's PC) · 3rd place button, thread screenshots, home/away balance, Stats page · site + bot DEPLOYED (cache v60)
- **DEMO EXHIBITION NIGHT 3rd place:** not added to live data from here (no admin sign-in). The owner presses **Add 3rd place match** on its admin Fixtures tab: it sets `finals.thirdPlace` and saves `finals-3rd` (semi-final losers) straight away; then enter score + stats as usual.
- **Bot thread screenshots:** GIFs/memes posted after the screenshot were being copied instead (newest first) and the bot stopped looking. Now only screenshot-like pictures count, and GIF-only copies are looked at again.
- **Home/away:** balanced per team in new round robins (tested 3-12 teams: never more than 1 off even, never more than 3 in a row on one side).
- **Stats page:** award cards + styled table; names/emoji/colours shared with the bot (`rules/stat-style.js`).
- Tests 206 (site) + 77 (bot) pass. Checked locally (desktop + phone).
- Noticed, not fixed: at exactly 1024 px wide with a player and an admin both signed in, the top bar's icons stick out 10 px (page scrolls sideways a little).

### 2026-10-24 · Claude (owner's PC) · free club moves · site + rules DEPLOYED (cache v59)
- Players leave their club straight away (Club hub → Leave); a lone manager's leaving disbands the club. Joining unchanged (one yes). Every club move (leave, accepting a join/invite) pauses while any event is running (10 min before start → finished/done/12 h). Rules: player may clear their own `teamId` (managers only when disbanding in the same save), manager may disband as last player, transfers kinds `left`/`disbanded` for players. Me page links to the Club hub for leaving.
- Tested locally: pause message during a running event; leaving after it; lone manager disbands. Tests 204 pass.

### 2026-10-24 · Claude (owner's PC) · award looks, ready-up, 3rd place match · site + rules + bot DEPLOYED (cache v58)
- **Award roles:** each stat role has its own name, emoji flair and colour (`STAT_ROLE_STYLE` in `bot/src/logic/stat-roles.js`, e.g. "💥 Spike Royalty · Top 3 ✨"). Gradient colours / role icons are used only if the server has `ENHANCED_ROLE_COLORS` / `ROLE_ICONS` (it doesn't yet). Existing roles restyled once (`statRoleLook` meta). Log: `[stat roles] new look`.
- **Ready-up** (`event.flow.readyUp`, **off** for existing events, **on** for new ones; Rule config → Match night): a free match waits on its match page (`pages/ready-up.js`) until `readyCount` (default team size) players per team press Ready (`events/{e}/ready/{fixtureId}__{playerId}`, new rules branch). Then it opens (reporting + bot thread). Admin "Start now" sets `fixture.startedAt`; a match with a score vote counts as started. Bell: "Ready up for your match". Bot reads `ready` (site-watch); rules copied to the bot.
- **3rd place match** (`finals.thirdPlace`, Rule config checkbox under Knockout): `finals-3rd` between the semi-final losers ("Loser SF1 / SF2"), shown under the Grand final with 🥉. Saved by an admin browser once both semis have results. Tick it on tonight's event to record the 3rd place game.
- Tests 203 pass. Checked on the local emulators (ready-up, start now, 3rd place, rules accept the ready doc).

### 2026-10-24 · Claude (partner's PC) · stats: players confirm, staff tick to submit
- **Discord** (match threads): once a screenshot is read, the bot posts "📊 Check your stats": each team's squad with their read numbers (✅ confirmed, ✏️ fixed, ⏳ to check, ⚠️ not on the screenshot). Buttons: ✅ My line is right, ✏️ Fix a line (form: whose line + the 8 numbers; players their own, 👑 captains anyone in their club, staff anyone), 👑 Confirm my team. Saved on `statsDraft.rows[i]` as `confirmedBy` / `editedBy` (existing bot rule). Threads stay open until staff submit; then the message says "Stats submitted".
- **Site**: new `/admin/stats` ("Stats" in the admin bar; the bell's stats to-dos go there): every match waiting for stats, per team a plain table of the squad with numbers and ✅/✏️/⏳, problems in words (no screenshot, names nobody claimed, unsure numbers), the screenshot. Tick → "Submit selected" saves playerStats + suggested MVP, marks reviewed, remembers on-screen names. "✏️ Edit" = the full result page. Logic in `rules/stats-draft.js` (tested).
- Cache `jvo-shell-v57`. Tests 197 pass.

### 2026-10-24 · Claude (partner's PC) · screenshots from match threads
- The bot looks in the match thread of every match that has a score but no screenshot (no vote has one, stats not done): pictures players posted there (newest first, up to 3) are copied to Storage under the poster's profile and saved on the result as `threadShots` (bot rule: may set `statsDraft`/`threadShots` on a pending result, or one with no stats). Re-checks every 5 min until one turns up, then says so in the thread.
- The site uses them: automatic stats reading (`shotFor`), the 📸 badge, the match page and the admin result page ("from the Discord thread").
- **Needs the bot's Message Content Intent** (Developer Portal → Bot); the bot warns at start if it's off. Cache `jvo-shell-v56`. Tests 194 pass.

### 2026-10-24 · Claude (partner's PC) · stats badges on results
- Every played match row (Fixtures → Results, event pages, Home) shows where its stats are up to: ✅ Stats confirmed (staff checked / stats saved), 📸 Stats submitted (screenshot in, waiting for staff), ⏳ No stats yet. Forfeits show none. `statsState()` / `statsBadge()` in `pages/parts.js`. Cache `jvo-shell-v55`.

### 2026-10-24 · Claude (partner's PC) · who's who: answers can be changed · bot UPLOADED
- Every drop-down lists everyone on both squads (anyone already down for a line says "has: <name>"); picking them moves them and the other line goes back to "who is?". Names answered in Discord keep their drop-down showing the answer (default), so a mistake can be fixed until staff check the stats. Lines the reading matched by itself are left to staff (`answerRow`, `askRows`).
- When every name has an answer the message turns green ("✅ Who's who") but keeps the drop-downs.

### 2026-10-24 · Claude (partner's PC) · bot UPLOADED: who's who drop-downs
- Uploaded from the partner's PC at 08:18 UTC (key `~/.ssh/jvo-bot-partner`, `npm run upload -- -Server ubuntu@54.252.252.126 -Key <key>`), no `.env` changes. Bot tests 70 pass.
- Log: welcomes, site queue, 1v1, `[matches] match threads in <#…> (26 open)`, club roles all started; no warnings or errors.
- Checked in Discord (read-only, from the server): all 18 open "❓ Who's who?" questions now have the drop-downs (0 old buttons left), 1 is "all sorted".

### 2026-10-24 · Claude (owner's PC) · partner PC key added to the bot server
- Added the public key `jvo-bot partner PC` (ed25519) to `~/.ssh/authorized_keys` on the bot server (owner authorised; old list backed up as `authorized_keys.backup-<time>`). Server: `ubuntu@54.252.252.126`. The original `jvo-bot` key still works. The partner PC can now `npm run upload` (save its own server + key in `bot/deploy/upload.local.json`).

### 2026-10-24 · Claude (partner's PC) · who's who drop-downs · bot NOT uploaded
- "❓ Who's who?" now has a drop-down per unknown name ("Who is AD? (17 PTS)", up to 5 per message, more appear as they're answered), listing both squads' players not placed yet (👑 captains) plus "🤖 Not a real player / a bot". Anyone on either team can answer for anyone, staff too (`answerRow`, `custom_id mt:who:<doc>:<row>`). Rows get `playerId` or `notPlayer: true`, plus `answeredBy`; one answer per line.
- Questions already sent are edited to the drop-downs when the bot restarts; their old "That's me" buttons still work until then.
- Bot only (rules unchanged: still only `statsDraft`). Tests 193 pass.
- The owner's account is out of usage: from now on the bot is uploaded from this PC (needs the server key and IP here).

### 2026-10-24 · Claude (owner's PC) · bot UPLOADED: who's who screenshots
- Bot tests pass (70, 3 emulator tests skipped). Uploaded 08:02 UTC, no `.env` changes.
- Log: started normally (welcomes, site queue, 1v1, `[matches] match threads in <#…> (21 open)`, club roles). No "could not update who's who" / "could not fetch the match screenshot" warnings, no errors, no crash restarts.
- Checked in Discord (read-only, via the API): all 12 open "❓ Who's who?" questions were edited after the restart and now show the screenshot as a big embed image (all 12 load). The one already sorted has it as an attachment.

### 2026-10-24 · Claude (partner's PC) · who's who shows the screenshot · bot NOT uploaded
- The "❓ Who's who?" message in match threads now has the match screenshot attached and shown big (the automatic reading gets names wrong, so players find their line by its stats). The bot downloads it from Firebase Storage (public) and keeps it in memory.
- Questions already sent get it too: after the bot restarts, it edits each open question once, attaching the screenshot (`io.edit(..., files)` replaces the attachments).
- Bot only: no site deploy needed. Tests 193 pass.
- **To do:** upload the bot (`npm run upload` from PowerShell in bot/). No `.env` changes.

### 2026-10-24 · Claude (owner's PC) · bot UPLOADED with stat roles (site + rules were already deployed by the partner's Claude, cache v54, so who's who works)
- Bot tests pass (70, 3 emulator tests skipped). Uploaded 07:56 UTC; server `.env` backed up, `STAT_ROLES=1` added (`MATCH_THREADS=1` kept).
- Log: `[stat roles] 8 roles made, 28 given, 0 taken away`. Welcomes, site queue, 1v1, match threads (13 open, new threads starting), club roles all started normally; no errors, no crash restarts.
- **Still to do:** deploy hosting + firestore rules from the entry below. Until the rules are live, the bot's "That's me" (who's who) answers will be refused.
- Tip: run the `ssh` edits from Git Bash; PowerShell 5.1 strips the quotes in remote commands.

### 2026-10-24 · Claude (partner's PC) · edit stats, who's who, stat roles · site + rules DEPLOYED (cache v54), bot NOT uploaded
- **Edit stats:** "✏️ Edit result & stats" on every match page for admins; each stat line on the admin result page has a player picker to move it to the right person (swaps if they already have one).
- **Who's who** (bot, match threads): when the site's automatic reading has in-game names it couldn't match (short all-zero names skipped), the bot posts "❓ Who's who?" in the match thread, pings the players the reading didn't place, and "That's me" buttons fill `statsDraft.rows[i].playerId` (+ `claimedBy`). Threads stay open (or reopen) until names are sorted. Admin result page picks up claims live. **firestore.rules:** bot may update only `statsDraft` on a pending result.
- **Stat roles** (`STAT_ROLES=1`, `bot/src/stat-roles.js`, `logic/stat-roles.js`): "🏆 Top 3 · <stat>" per stat, held by the current top 3 (ties included) across published events; re-checked every `STAT_ROLES_MINUTES` (30) and on `/pickup syncroles`. Meta `statRoles`, `statRoleHolders`.
- **Stats reader fixes:** always downloads a fresh copy (an old cached copy from before the CORS fix was refused); failed reads retry after 15 min.
- Cache `jvo-shell-v54`. Tests 193 pass.
- **To do:** upload the bot and add `STAT_ROLES=1` (Manage Roles already needed for club roles).

### 2026-10-24 · Claude (partner's PC) · stats read on upload · DEPLOYED (cache v53), checked live: read 4 matches by itself
- **Automatic stats reading** (`public/js/stats-reader.js`): any open admin browser reads a match's screenshot as soon as its score is in (`statsStatus: 'pending'`), from the site or Discord, and saves it on the result as `statsDraft` `{ shot, readAt, by, rows | error }` (`reading: true` while one browser has it, others wait 3 min). New optional field on `results`; no rules change (admin update). Saving the result replaces the doc, so the draft goes.
- Admin result page opens with the stats table already filled ("⚡ Read automatically…"); bell says "⚡ Stats read, ready to check".
- Fix: the result page kept losing a reading/entry when a live update redrew it; it now keeps state for the same match.
- Cache `jvo-shell-v53`. Tests 188 pass; loads without errors locally; reading not yet tried on the live site.

### 2026-10-24 · Claude (partner's PC) · Storage CORS fixed
- "Read stats" failed on players' screenshots because Firebase Storage had no CORS setting: pictures showed, but the browser couldn't download them for the reader. The owner set it in Cloud Shell from `storage-cors.json`; checked from the live site: screenshots now download and open (1920×1079 WebP).
- Deployed (hosting, cache v52, checked live): `ocr.js` turns any picture it can't open directly into a PNG first; `admin/result.js` explains a blocked download (save it, then "Read a screenshot from this computer…"). Cache `jvo-shell-v52`.

### 2026-10-24 · Claude (owner's PC) · bot UPLOADED with match threads
- Bot tests pass (65, 3 emulator tests skipped). Server `.env` backed up (`~/jvo-bot/.env.backup-<time>`), `MATCH_THREADS=1` added, bot uploaded and restarted at 07:08 UTC.
- Log: `[matches] match threads in <#1563449168847179787> (0 open)`. The bot **created #match-threads** itself (no `MATCH_CHANNEL_ID` set) and started threads for 7 open DEMO EXHIBITION NIGHT matches. Welcomes, 1v1, site queue and club roles started as normal; no errors, no crash restarts.
- Not yet seen: a thread closing (15 min after the final score). If closing/locking fails, give the bot **Manage Threads**. Roll back: set `MATCH_THREADS=0` in `~/jvo-bot/.env` and `sudo systemctl restart jvo-bot`.
- Note: upload with `npm run upload` from **PowerShell**. From Git Bash, `tar` is Git's and packing fails.

### 2026-10-24 · Claude (partner's PC) · site + rules DEPLOYED, bot NOT uploaded
- **Whole site live:** every read in `data.js` is now a Firestore listener; `app.js` redraws the page, bell, bars, reel and featured card when data changes (waits with a "New changes" button if someone is typing). Team chat is kept across redraws (`data-keep`, `live.js`). Pickup page lost its own watchers (now global).
- **Admin bell:** Clear (one / all, per device), "show cleared", pop-up alerts for new admin to-dos, count in the tab title. Chat check is a live listener (no more 150 reads per bell update).
- **Discord match threads** (`bot/src/matches.js`, `match-views.js`, `site-watch.js`, `logic/matches.js`, `MATCH_THREADS=1`): thread per match when it opens, pings both squads, Report score form (set scores + screenshots), captain Confirm, reminders every 10 min (max 6, then admins), final score, closes after 15 min. Votes saved as the site does (`via: 'discord'`). Site rules copied to `bot/src/site-rules/` (`node scripts/sync-bot-rules.mjs`, test keeps them in step).
- **Captain Discord role** (`CAPTAIN_ROLE`, default "Captain", needs `CLUB_ROLES=1`).
- **Rules changed (need deploying):** firestore.rules (bot may vote for a player, `matchThreads`), storage.rules (bot screenshots up to 10 MB). Match page links the thread; votes show 👑 / "via Discord".
- Tests: 188 pass (3 emulator tests skipped). Checked the site loads live data in a browser (read-only); not tested with a real Discord server or emulator.
- **Deployed** 2026-10-24 during DEMO EXHIBITION NIGHT: firestore.rules, storage.rules, hosting (cache `jvo-shell-v51`). Live site checked: loads, no errors.
- ~~To do: upload the bot~~ Done, see the entry above. CLAUDE.md feature notes not updated yet.

### 2026-10-24 · ChatGPT
- Clear fixtures now requires exact `CONFIRM` and warns about permanent deletion of unfinished fixtures and votes, schedule rebuilding and disruption during a live event.
- Validation: 177 tests passed, 3 skipped; confirmation handler checked for cancellation, blank/wrong text and exact CONFIRM. JavaScript syntax check passed.
- Deployed to Firebase Hosting (`i-love-jvo`) from this workspace on 2026-10-24. Live JavaScript and cache v50 verified after release. Authenticated admin browser/emulator verification remains outstanding; confirmation branches were checked with a mocked handler.

### 2026-10-24 · Claude (GitHub)
- Connected the project to https://github.com/changeman11/ilovejvo and pushed the full history (checked for secrets first). The bot session fixed 1v1 game numbers (`008a470`, deployed). The first real 1v1 (killerado beat shin) worked end to end.

### 2026-10-24 · Claude
- **Event rules:** a "📜 Event rules" section on every event page (`pages/event-rules.js`), written from the event's own settings. It covers teams and sign-ups, match format, fixtures, knockout, the night, results and integrity, and the table. Deployed.
- **Handover pack:** `HANDOVER.md`, `AGENTS.md`, `PROGRESS.md`, root `.env.example`; fixed two stale lines in `CLAUDE.md` (image storage, admin sign-in).
- **Match night flow** (`rules/flow.js`):
  - matches open at the start and per team
  - captain one-tap confirm
  - break before the finals (default 15 min, can be "admin opens")
  - stuck-match alerts after 10 min
  - pause / open early / open finals controls on the admin Fixtures tab
  - Featured card becomes a live board; "Live now" panel on Home
  - rules `votingOpen()`

  Deployed with the rules.
- **Featured card:** × folds it to a ★ tab (it used to hide it for good), ticking countdown, start time in the viewer's own time zone (named). Deployed.
- **Staff badges, Teams tab squads**, and earlier work: see `git log` and `CLAUDE.md`.
