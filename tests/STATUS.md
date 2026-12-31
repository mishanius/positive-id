# State of the game part

19:43: first playable version.

- `npm run build` and `npm test` are green.
- Mission 1 can be played from the menu to won and to lost, with real touch events (390 x 844, also turned to 844 x 390 in the middle of a
  flight) and with mouse, wheel and keys (1280 x 720), on the real city, in a real browser on a real graphics chip.
- Console: one 404 for `vehicles/vehicles.json` as long as the file does not exist; nothing else.
- How to repeat it: build, then run `tests/play.mjs start | touch | touch-wide | mouse` (DIST, OUT and CHROME in the environment).
- Known rough edges: only people on foot are drawn as people so far (cars, trees and street things are simulated, but have no models yet);
  the voices are not in yet.
