# State of the game part

**Levels (1 January, 17:45; the table is `docs/levels.md`, all twenty are in):** the page is in the game at once, in the first level that is not won, without a menu; its first start has the number of the level as
seed, because a still picture of it stands there. The clock waits for the first touch, 8 s at most. What is won is kept under the name of the level (`pid.stars`), the old list by number is taken over once. None is locked.
- `src/game/missions.ts` has all numbers. `src/sim/runner.ts`: a man who sprints from house to house, in at one side and out at another; pairs (one aims and looks out, the other runs). `blend` in `src/sim/armed.ts`: he lives
  like everybody (`life.ts`), the rifle under the coat, along the leg or in a bag that he opens every 10 to 12 s; it shows now and then (`src/sim/shows.ts`), and only then the radio confirms it. `star`: the man who does what is
  new in a level, in the first view: he waits for the bus and does not get in, he goes through a house, he opens his bag, he gets out of his car. Seen for more than half of the time, out of sight for 41 s at most.
- `src/game/forecast.ts`: a house will hide the locked man before a missile comes down (`HudState.hides`), said about everybody so that it does not tell who is armed. Who fires at once misses 15% of 150 shots, who waits 2% of 128.
- `src/sim/chase.ts` the wanted man, his door and his car (with a double, cars like his, stops under trees); `src/sim/door.ts` getting in and out; `src/sim/racer.ts` how he drives (looks 50 m ahead on ten places across the
  street, others pull over, nobody is run over, touches another car in less than 0.1% of the time, can turn round in the street); `src/game/pursuit.ts` alert, door, car, lost, order, hit. The ring and the time until he is out
  of town make it hard. In level 3 he stays in the open after the order: 1 broken lock in 40 flights.
- Robots: `tests/robot.ts` knows who is armed; `tests/chaser.ts` follows the car 0.3 s late and a good centimetre beside (stops him in 30 of 30 in level 3, 28 of 30 in 5, 20 of 24 in 8, 18 in 10 and 15, 17 in 13 and 18, 16 in
  20); `tests/watcher.ts` does not know who is armed and looks at people one picture after the other (wins nine of ten in chapter 1, eight in 2, seven in 3, seven in 4, in 5 to 10 minutes). With real touches on the test
  computer levels 1 to 15 have been won twice each.

**Loading (1 January, 00:57):** a phone asks for 8 things before the game begins: the page, the program, the style, three fonts, the still picture and one pack (4.9 MB on the line, at most 5).
First visit 2.4 s, later visits 1.15 s on the test computer with 300 ms before every answer; before the packs it was 28 s and 7 s.
- `tools/pack/pack.mjs` puts the files together (lists FIRST and MORE), `src/load/pack.ts` reads them while they arrive, `src/game/guard.ts` answers every `fetch` from them.
- 15 s without a byte: the pack is given up and every file is asked for alone. After a fall one thing at a time, and the city ends at the centre.
- `public/sw.js` keeps the game on the phone: the page is asked for first (2.5 s), everything else comes from the phone; it starts without a line.
- `src/world/read.ts` gives the centre first and the city around it while the menu stands; a mission that has begun goes on in the centre, the next one has all of it.
- The still picture of the opening view (`public/still`) stands there until `view.complete`; it has to be made again when the map or the light of the menu changes.
- `tests/gate.test.ts`: the pack is small, its files exist. `tests/kept.mjs` (browser): later visits, no line, a line that hangs, a new version; its last line compares releases.

**The first minutes (01:12, `tests/first.test.ts`):** missions 1 and 2 begin at x10 beside the first man; two taps go four times closer; four seconds after a hit the camera glides out
to x12 unless somebody touches it; a tap on the map or on the arrow ends at x8.6; a ring shows who stands too close to a locked man. The start is chosen so that the first man is in view for
at least 34 of the first 40 seconds in mission 1. In missions 1 and 2 the drone almost stands still while a missile flies: 199 of 199 fair shots hit. A robot that plays with real
touches needs 13 to 15 s for the first man, 20 to 27 s from one hit to the next, and kills nobody unarmed (01:35).

**Only the armed (03:21, `src/game/danger.ts`, `tests/first.test.ts`):** the ring asks who will be inside at the hit, ten seconds ahead, cars that come past included. While a missile flies and
somebody will be in it, FIRE becomes STEER AWAY from six seconds before the hit (or Space, or dragging): the laser goes to the nearest ground without people, away from the street. Shots
fired into a calm ring that kill somebody unarmed, 65 a mission: Market day 20% before, 5% now if nobody touches the button and 0 with it; Blackout 13, 3, 0; Dust 15, 2, 0; Endless watch
15, 8, 0. The button is offered in 8 to 12% of them. In missions 3 and 4 passers-by stop before they walk into it. Armed men leave a crowd after 12 seconds: in Market day one waits for a
calm ring longer than 42 s in one of ten cases.
**Searching (`src/game/reports.ts`):** 8 s over an area without an armed man in sight: NOBODY; after 40 s the area becomes smaller (60 m, then 40); about a car the radio says after 30 s which
one it is and where it goes. All missions begin close (x8 to x10). 10 minutes in missions 1 to 4, 12 in Dust, 8 in the endless watch.
**Two taps:** every tap within 0.7 s after a lock belongs to the one that took it; `tests/play.mjs pairs` tries it with real touches.
**What the phone really does:** `src/game/diary.ts` keeps pictures a second, the slowest tenth and the size of the picture for the last twelve missions; `last.html` shows three.

**The city around the square is alive (`tests/around.test.ts`):** the cross goes out to `reach`, the last 80 m get heavier and nobody ends outside; the drone follows. 55 more
cars drive in the outer streets, 60 more people walk there up to 900 m from the middle, 1,800 more cars are parked. The map brings their walkways. Everybody keeps to his part of the city; armed men and their cars never leave the square. What is more than
900 m from the cross moves in every fourth step. Together 0.12 ms more a picture here, about 0.4 ms on a phone. Without `reach` in the map everything is as before.
**Fairness:** in missions 1 and 2 a man who is locked while the missile flies stops at the corner when he would otherwise be behind a house at the end: 6 instead of 9 of 100
locked shots miss on this map. The others cannot be saved by stopping, because the house slides in front of him while the drone flies on; there the rule stays.
**Parking:** cars only use bays with room in front: of 101 manoeuvres two touch a neighbour, by less than 10 cm; before it was every fourth, up to a metre.

**Hints on the small map (`src/game/reports.ts`, `tests/reports.test.ts`):** `HudState.hints` is filled in every mission: one area for each man or group (40 m), radius
80 m in missions 1 and 2, 100 m in 3 to 5, 120 m in Endless, 130 m for a driving car. In 389 reports of the test the man was outside his area 0.4% of the time, never longer
than six seconds, and never nearer to its middle than 24% of the radius. `goto(x, z)` from the map: 0.6 s, lets go of a lock, and shows three quarters of the area across the screen; not
while a missile needs the locked target. Armed men are in the open 99%, 100% and 95% of the time in missions 1, 2 and 3.
My spoken reports (ARMED MAN 180 M UP RIGHT) are gone: the areas say it better.

**Guard against being closed by the phone (`tests/play.mjs fall`):** the record `pid.run` names every step; an unfinished start is followed by a light one (quality `safe`), after two
falls it stays light until the player changes the quality; a lost picture waits for a tap; every error is in the record, on `last.html`, and with `?debug=1` on the screen.
`?quality=low` in the address chooses a quality for tests.

- To repeat it: build, then `tests/play.mjs start | touch | touch-wide | mouse | all phone | close | poses | fall | first | first safe | heap | switch | outside phone` and `tests/kept.mjs`
  (DIST, OUT and CHROME in the environment).

| Test | Result |
|---|---|
| Missile on a still laser, a walking man, a car at 50 km/h | 0.3 m, 1 m, 2.5 m; exactly 600 steps |
| Target behind a house | the house is hit, the man lives |
| Ten minutes with 260 people and 110 cars | nobody in a wall or on a car |
| Every armed man out of sight | never longer than 40 s |
| 30 minutes of traffic | 5 to 9% of the time standing, longest wait 41 s |
| Careful robot, mission 1 | wins 20 of 20 |
| Mission 3 | who fires at once loses 10 of 20; who takes care wins 11 of 12 and harms nobody |
| Man inside his area on the small map | all but 0.4% of the time |
| Cost | 6 ms for a second of model time here, about 0.4 ms a picture on an old desk computer |
