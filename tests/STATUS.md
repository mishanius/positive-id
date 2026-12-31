# State of the game part

19:43 first playable version. 20:36 all missions, all tests of the plan.

**20:50 Guard against being closed by the phone (points 1, 2 and 4) is in and tested (`tests/play.mjs fall`):**
the record `pid.run` names every step, every file and every shader; an unfinished start is followed by a light one (quality `low` until `safe` exists, one
constant `LIGHT` in `src/main.ts`), and after two falls it stays light until the player changes the quality; a lost picture waits for a tap; every error is in the record and
with `?debug=1` on the screen. `?quality=low` in the address chooses a quality for tests. The parts of the picture now load one after the other.

- `npm run build` is green. `npm test`: everything of the simulation and the game is green (about 40 s).
- Played in a real browser on a real graphics chip, without an error in the console: every mission starts; mission 1 from the menu to won
  and to lost, with touch events (390 x 844 and 844 x 390, the phone turned in the middle of a flight) and with mouse, wheel and keys.
- How to repeat it: build, then `tests/play.mjs start | touch | touch-wide | mouse | all | close | poses` (DIST, OUT and CHROME in the environment).

| Test | Result |
|---|---|
| Missile on a still laser, a walking man, a car at 50 km/h | exact, 0.3 m, under 2.5 m; exactly 600 steps |
| Target behind a house | hits the house, the man lives |
| Ten minutes with 260 people and 110 cars | nobody in a wall or on a car |
| Every armed man out of sight | never longer than 40 s |
| 30 minutes of traffic | 5% of the time standing, no jam that stays |
| Careful robot, mission 1 | wins 20 of 20 |
| Robot that fires at once, mission 3 | loses 6 to 10 of 20; the careful one kills almost nobody innocent |
| Cost | 7 ms for a second of model time here, 0.4 ms a picture on an old desk computer |
