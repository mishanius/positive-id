# State of the game part

19:43 first playable version. 20:36 all missions, all tests of the plan.

**22:20 The city around the square is alive (`tests/around.test.ts`):** the cross goes out to `reach`, the last 80 m get heavier and nobody ends outside; the drone follows. 55 more
cars drive in the outer streets, 60 more people walk there up to 900 m from the middle, 1,100 more cars are parked. The map has no walkways outside, so `src/sim/pavements.ts` derives them
from the ground: 21 km, every node on a pavement, none through a wall. Everybody keeps to his part of the city; armed men and their cars never leave the square. What is more than
900 m from the cross moves in every fourth step. Together 0.12 ms more a picture here, about 0.4 ms on a phone. Without `reach` in the map everything is as before.
**Fairness:** in missions 1 and 2 a man who is locked while the missile flies stops at the corner when he would otherwise be behind a house at the end: 6 instead of 9 of 100
locked shots miss on this map. The others cannot be saved by stopping, because the house slides in front of him while the drone flies on; there the rule stays.
**Parking:** cars only use bays with room in front: of 101 manoeuvres two touch a neighbour, by less than 10 cm; before it was every fourth, up to a metre.

**21:37 Hints on the small map are in (`src/game/reports.ts`, `tests/reports.test.ts`):** `HudState.hints` is filled in every mission: one area for each man or group (40 m), radius
80 m in missions 1 and 2, 100 m in 3 to 5, 120 m in Endless, 130 m for a driving car. In 389 reports of the test the man was outside his area 0.4% of the time, never longer
than six seconds, and never nearer to its middle than 24% of the radius. `goto(x, z)` from the map: 0.6 s, lets go of a lock, widens to 8 degrees when it was closer than 6; not
while a missile needs the locked target. A mission begins over the area of an armed man, 9 degrees wide, from a side where nothing hides him; in mission 1 he can be seen
within the first 40 s in every test. Ten minutes in missions 1 and 2, eight in the others. Armed men are in the open 99%, 100% and 95% of the time in missions 1, 2 and 3.
My spoken reports (ARMED MAN 180 M UP RIGHT) are gone: the areas say it better.

**20:50 Guard against being closed by the phone (points 1, 2 and 4) is in and tested (`tests/play.mjs fall`):**
the record `pid.run` names every step, every file and every shader; an unfinished start is followed by a light one (quality `safe`), and after two falls it stays light until the player changes the quality; a lost picture waits for a tap; every error is in the record and
with `?debug=1` on the screen. `?quality=low` in the address chooses a quality for tests.

**21:01 Memory (point 3):** the parts of the picture load one after the other with an empty frame between them (`src/view/parts.ts`), and every copy of what the
graphics chip has received is dropped at once (`src/view/release.ts`): 23 MB script heap and 27 MB array buffers at 390 x 844 in the menu, before 23 and 202.
`tests/play.mjs heap` lists who holds what.

**21:31 Menu first is in and checked in the browser (390 x 844):** the menu stands after 0.5 s and its start button fills up while the city loads; a tap is remembered;
everything is ready after 10.5 s, in 211 named steps, without an error. On phones files are opened strictly one after the other with an empty frame between them, one
picture unpacked at a time (`src/game/guard.ts`, `tests/guard.test.ts`); the record names `file`, `open`, `decode`, `upload 5.2 MB`, `shaders 12`. After a fall the line is
`Light picture. Last stop: decode textures/roof_white_c.webp`; it can be selected and stays until a mission starts. A light start uses `quality=safe` and leaves out roof
things, scenery further than 350 m, the unseen first hit and the warmth map. Phones start with `low`. `tests/play.mjs first` and `first safe` show both starts.

- **21:42**: `npm run build` and all 40 tests of `npm test` are green (32 s). The build of 21:39 played mission 1 by touch from the menu to won, and started all six
  missions on a phone screen, without an error in the console.
- To repeat it: build, then `tests/play.mjs start | touch | touch-wide | mouse | all phone | close | poses | fall | first | first safe | heap | switch` (DIST, OUT and CHROME in the environment).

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
