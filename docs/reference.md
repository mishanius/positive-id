# Reference: what the real place looks like

Looked at: 24 open photographs of the streets inside our square and around it, and a view of the whole square from the air (only to look at, nothing of it is in
the repository). **Measured** means: median of the pixels, in the picture's sRGB. **Use** means: linear albedo for our materials; that column is judged, because
pictures from the air are stretched and make bright things too bright. Positions are in the game's axes (x east, z south).

## 1. Colours

| Surface | Measured (median; dark to light) | Use, linear r g b |
|---|---|---|
| Roof, whitened (69% of all roofs) | `#ddd8c4`; `#cac5b3` to `#efecd9` | 0.62 0.60 0.52 |
| Roof, grey: old white, concrete, gravel (16%) | `#a2a086`; `#76766c` to `#adaa94` | 0.31 0.30 0.24 |
| Roof, dark bitumen or panels (2%) | `#283b41` | 0.06 0.06 0.06 |
| Roof, tiles (13%, one quarter only) | `#dea676`; `#b67f5a` to `#f3b386` | 0.42 0.22 0.12 |
| Wall in the sun | `#dcd2ba`; `#ccc3b3` to `#f3decf` | by colour family, see 2 |
| Wall in the shade | `#7a7a7e`; `#746d75` to `#7f8387` | the same wall |
| Asphalt | street `#626160`, from the air `#77705c`; `#504c3c` to `#ab9c83` | 0.13 0.12 0.10, repairs 0.06 |
| Car park | `#827860` | 0.15 0.14 0.11 |
| Pavers of the pavements | `#7d7159`; up to `#bda68a` | grey 0.26 0.24 0.20, red 0.28 0.13 0.09, sand 0.42 0.35 0.25 |
| Plaza, light stone | `#bbae90`; up to `#f0e1c3` | 0.40 0.35 0.26 |
| Path in a park | `#a7916d` | 0.33 0.26 0.17 |
| Bare soil, building land | `#a89772`; up to `#ead7b5` | 0.30 0.23 0.14 |
| Beach sand, dry | `#f1e0bc`; `#e0caa0` to `#f6e6c3` | 0.50 0.42 0.29, wet 0.24 0.19 0.12 |
| Lawn, watered | `#64775a` | 0.07 0.11 0.035 |
| Grass, dry, with earth | `#797150`; `#403c27` to `#ccba9a` | 0.20 0.17 0.09 |
| Tree crown | `#243e22`; `#0b190c` to `#445b41` | 0.030 0.050 0.020 for the whole crown, single leaves twice that |
| Sea, deep / over sand | `#05302f` / `#397659`; foam `#c1c2a2` | 0.010 0.030 0.040 / 0.05 0.16 0.15 |

- **Counted on the 401 near houses** (a newer and sharper picture from above): 86% flat roofs, 10% tiled, 4% both. Of the flat ones half are bright white, two in five a worn light grey, one in twenty dark; the middle one is
  `#c9cac2`, tiles are `#e7ab90` in the same picture.
- **Everything pale is warm, everything dark is nearly neutral.** No pure white and no pure grey: whites lean to cream, asphalt to dust.
- **Sun to shade:** a wall in the sun is 3.3 times as bright as one in the shade (linear), and the shade is a little bluer. That is much softer than a game's usual shadow: bright ground lights it.
- **Green is very dark** next to the houses: crowns reflect about a twentieth of what a white roof does. That contrast is what makes the place look real from above.
- **Air:** from the drone photographs, contrast falls by a fifth to a third within 1 to 5 km; the veil is blue-grey, near `#a8b4c0`, and almost white at the horizon.

### The same things in the light of four real flights

Four panoramas taken 110 to 190 m over the park and the marina, so just what the player sees; each place was looked up at its position, the colours are medians as the camera wrote them (sRGB).

| Thing | Clear sun (December): in the sun | in the shade | Thin high cloud (October) | Evening sun (April): in the sun | in the shade |
|---|---|---|---|---|---|
| Wall, white or cream paint | `#f2eee9` | `#6d6f78` | `#c6c5c4`, south side `#d2cfcc` | `#9a8774` | |
| Paving, light | `#ccc3bf` | `#4f4e51` | `#cbc5bf` | `#9e8b7f` | `#5d4e41` |
| Asphalt | `#918989` | `#373a42` | `#8a8785` | `#948274` | `#514a41` |
| Bare earth | `#a69484` | `#494747` | `#b69f8a` | `#a68f7e` | `#51463a` |
| Dry grass | `#988e70` | `#3b3e37` | `#817a60` | `#a69586` | `#5a4d43` |
| Lawn, watered | `#6c734b` | `#2b3132` | `#5b7028` | | |
| Crowns | `#585848` | `#2d2d25` | `#3c3d27`, their shaded half `#161913` | | |
| Beach sand, dry | `#e7d4c4` | | `#e9e1d7` | `#a89282` | |
| Sea at 1, 2, 4 km | `#277298`, `#256298`, `#3774ae` | | `#8fb6cf`, `#aec8e1`, `#b8d1eb` | `#717471`, `#828483`, `#8c8c8a`; under the sun `#e4c8a7` | |
| Sky at the horizon, 4, 15, 25 degrees up, away from the sun | `#a0bdd9`, `#afc9e1`, `#599bd3`, `#3977b7` | | `#d3dfed`, `#f6f8f6`, `#f8f8f9`, `#fafafa` | `#a4bed4`, `#97bbd6`, `#7aa7ce` | |
| the same on the side of the sun | `#eafbfe`, `#d5f5fe`, `#94c8fa` | | `#fdfdfd`, `#fefefe` | `#ddc4a6`, `#e0c6a6`, `#fffeda`, `#fffbec` | |

- **Sun to shade** in linear light: 6 to 7 on ground and walls under a clear winter sky, 3 to 4 in the evening. **Shade is blue-grey, never brown;** under thin cloud all sides of a house are nearly the same.
- **Haze,** linear light of the darkest things at 0.4, 0.8, 1.3, 2 and 3.2 km: clear 0.013, 0.019, 0.035, 0.052, 0.070; thin cloud 0.017, 0.025, 0.062, 0.112, 0.150; evening 0.034, 0.041, 0.131, 0.319, 0.371. As a veil
  `colour * (1 - exp(-d / L)) + thing * exp(-d / L)`: clear L 8.6 km, colour `#5e7eab`; thin cloud L 7.5 km, `#94aed4`; evening L 2.2 km, `#b5b8c2`. At 2 km a dark tree is no longer dark green but slate blue.

## 2. Walls

Colour families of `Building.colour`, linear: 0 white 0.66 0.64 0.58 · 1 cream 0.60 0.54 0.42 · 2 warm sand 0.48 0.40 0.29 · 3 pale grey 0.46 0.46 0.44 · 4 cream, lower floors stone
0.50 0.44 0.34 · 5 white with bands 0.24 0.24 0.25 · 6 pale peach 0.58 0.46 0.36 · 7 raw concrete 0.30 0.29 0.27. Cream and sand are by far the most common among the older houses; white belongs to the towers by the sea.
- **Floor height** 2.98 m, measured on the rhythm of the floors of some 100 houses; towers 3.4 to 3.7 m, shops below up to 4.5 m. The facade repeats in columns of 2.8 to 3.6 m and does not change from floor to floor.
- **Counted on 387 near houses** (street pictures, percent of each group):

| | 1 to 3 floors | 4 to 12 floors | 13 and more |
|---|---|---|---|
| Colour | white 46, beige and cream 44, grey 7 | white 47, beige 47, tan 3, grey 3 | beige 50, white 33, grey 17 |
| Wall | plaster 63, stone 26, concrete 11 | plaster 81, stone 13, concrete 4 | concrete 56, stone 28, plaster 17 |
| Stone slabs | whole house 21, lower floors 15 | whole house 10, lower floors 6 | whole house 22, lower floors 11 |
| Ground floor | garden wall 53, lobby 16, shops 7 | lobby 33, shops 29, wall 19, flats 7, open columns 5 | shops 33, lobby 17 |
| Balconies | none 58, full width 27, middle 11 | full width 46, middle 19, sides 18, none 18 | full width 72, middle 17, none 11 |
| Rails | glass 43, solid 30, bars 27 | glass 35, bars 33, solid 32 | glass 50, solid 31, bars 19 |
| Balconies closed with windows | some 21 | some 53 | some 44 |
| Window frames | white 57, brown 27, dark 14 | white 62, brown 22, dark 11 | dark 44, white 33 |
| Wall in the sun, from above | white `#d6d4c6`, beige `#c8bfa9` | white `#dad9cc`, beige `#d9cfb8` | `#cac7bb` |

  Shutters, where there are any: brown on three houses in four, white on one in four.
- **Old blocks (4 to 9 floors):** rough plaster, stained under sills and slabs. Every window has a **roller shutter** (white, beige or grey aluminium, many half down). Most balconies are **closed** with
  aluminium frames and sliding glass, each flat in its own way, so no two floors match. One or two air conditioners per flat hang on the wall, with pipes. Slatted screens hide the laundry. Slab edges show as thin lines.
- **Newer blocks:** cream stone slabs up to the second floor or to the top, wide balconies that keep the same place on every floor, glass or solid rails.
- **Towers by the sea and in the centre (17 to 41 floors):** white and light grey; balconies across the full width give strong horizontal stripes; some turn or shift from floor to floor; a darker, set-back top; one tower of dark glass.
- **Ground floor:** open columns with cars, or a lobby behind plants; along the shopping streets shops with awnings and signs (no real names in the game).
- **Windows** are small against the wall: 1.0 to 1.5 m wide in bedrooms, 0.6 m in bathrooms, 2 to 3.5 m of glass behind a balcony. In the day they are dark, not blue.

## 3. Roofs

- Flat, with a parapet that is a little darker or lighter than the roof and throws a thin shadow line. White paint, worn through to grey in patches; brown rings where water stood.
- **Solar water heaters** on every roof up to about 9 floors: a white lying tank over a dark tilted panel, all looking south, in rows along the house. About 8 to 12 on a long block, 4 to 8 on a compact one, 1 or 2 on a villa.
- One or two **stair heads** (a box 2.5 to 3 m high) near the middle, a lift house on taller ones; between them boxes: air conditioners, tanks, vents; a few dishes and thin masts. From above one counts 4 things on a low house, 6 on a block, 7 to 8 on a hall.
- **Towers** have few or no solar heaters: machine houses, big air conditioners, a helipad-like empty middle, a high rim.
- **Malls and halls:** large light roofs with 8 to 12 big machines in a grid and ribs of light strips.
- **Villas:** hip roofs of orange tiles with flat white parts (stairs, terraces), white pergolas, garden walls of 1.5 to 2 m, a car in front.

## 4. Streets

- **Boulevards:** two lanes each way, a green strip of 3 to 8 m between them with **palms every 8 to 10 m** and low bushes or flowers, light grey double-headed lamps every 25 to 30 m, pavements of brick-red pavers.
- **Kerbs** are painted blocks: **red and white** along both sides of nearly all main streets, round every junction, roundabout and bus stop, black and white on a few strips and roundabouts, bare concrete in side streets. Blue and white
  (paid parking) does not occur in this part of the city. The paint is fresh and saturated: it is the first thing one recognises.
- **Side streets:** two or three cars wide. Parked cars stand along two kerbs in five, on a third to a half of their length, across to the kerb in a few short streets, and not at all on the others; the rows stop at crossings and for
  trees. Dark round ficus crowns nearly touch across the road.
- **Cars:** white, silver and grey most of all, then black, a few red and blue ones. Yellow number plates (no readable numbers in the game).
- Steel bollards at corners, a few stretches of steel railing at the kerb (four of tubes in blue or red, the others plain bars), groups of two to four big green bins every 60 to 80 m, lamps on one side only, thin cables between old houses, yard walls, hedges cut flat.
- **Crossings** have wide white bars and a strip of studded pavers on both sides, at the roundabouts by the marina on a red-brown ground. They are at roundabouts, at traffic lights and in front of schools and shops; side streets have
  none, people cross there at the corner. Bars are painted only where somebody has seen them in the street, where the open map names a crossing, and at roundabouts and lights.
- **Roundabouts** have no lawn today: bare sandy soil with dry scrub, with six date palms or five fan palms, one is paved in a spiral of light grey and white; only the round square of the sails is watered. Of the strips between two
  carriageways a third has a thin pale lawn (the boulevard along the coast), a fifth is bare reddish soil, the others are grey, paved or dry.

## 5. Green, sand and sea

- **Crowns cover** 34% of the ground between the houses in the north-east, 28% in the east and in the park, 25% in the south-east, 20% by the towers, 17% near the beach. Lawn is rare (3 to 4%); most open ground is dry
  grass, pavers and pale earth. In the game trees stand where they stand in reality, the widest crowns first; only the palms in the green strips and by the sea are set by rule.
- **The park** is a pattern of groves and dry meadows, light curved paths, a round open-air theatre, blue and orange courts.
- **The beach** is wide (65 to 120 m), flat and nearly empty of plants, darker in a strip of 5 to 8 m at the water. Low dunes lie between it and the villas in the north, a **red running track** along the boulevard.
  Nobody puts up umbrellas there and no kiosk stands on the sand: there are 16 flat roofs of white cloth on four poles in two slanting rows, and a yellow lifeguard house.
- **The walk by the sea** begins at a low wall with a broad light top. In the south behind it: 6 m of brown pavers, 8 m of lawn with low fan palms, a second path of 2 m, a hedge; farther north 18 to 20 m of light slabs and red-brown
  pavers with planted beds.
- **The sea** breaks in 2 to 4 white lines over the sand bars: turquoise close to the beach, deep blue-green behind.

## 6. What stands where (x, z)

| Place | Around | Houses |
|---|---|---|
| Beach, promenade, dunes | from x -220 in the north (z -600) to x -600 at z 170 | white halls with arcades behind the walk |
| Villas with tiled roofs | x -150 to 200, z -450 to 80 | 2 and 3 floors, close together, gardens |
| Old blocks | x 200 to 600, z -600 to 150 | long ones 4 to 6 floors, compact ones 8 to 12 |
| Coastal park | x -415 to 20, z -70 to 570 | open-air theatre at -131, -2 |
| Towers by the marina | x -520 to -250, z 180 to 610 | 10 and 22 floors with low row houses between them |
| Centre | x 60 to 400, z 420 to 680 | towers of 14 to 41 floors, two malls; a round hall and squares at -87, 617 |

**On the horizon in the north:** the harbour with 18 orange-red gantry cranes of 60 m (2.6 to 4 km from the middle), behind it the chimneys of the power station, three of 150 m side by side (5 km), a lighthouse and two white round
tanks on a hill (1.8 km), and north-west of it eight cargo ships at anchor, 2.7 to 6.3 km out.

Seven roundabouts and the round square of the sails (see landmarks.md); the boulevard along the coast runs from north to south through the middle, a second one from the centre to the east.

**How high the houses are** (floors: one in ten is lower than the first number, half lower than the second, one in ten higher than the third): villas 2 · 3 · 7; eastern blocks 3 · 5 · 10; middle and south-east 4 · 7 · 11; towers
by the marina 3 · 3 · 10 and five of 22; centre 3 · 10 · 17 and three of 40 and 41; two single towers of 20 and 24 in the north-east.

**The ground is a slope,** heights above the sea: beach -2 to 5 m, lake 8 to 10 m, boulevard along the coast 17 to 31 m, villas 24 to 28 m, centre and middle of the eastern quarter 34 to 36 m, north-east 41 m. So one looks up
from the beach to the houses, and streets to the sea go down 3 to 5 m in every 100 m.

## 7. How to read `city.json`

- `curbs`: walking along `p`, the raised side is on the **left** (seen from above). The stones hide the step of 0.14 m; `ground.bin` has no wall there.
- **From the survey** (`tools/survey/facts.json`): roofs, floors where they are sure, trees and bushes, streets with palms, parked buses, worn tracks (`path`), and what lies between the houses: `grass`, `plaza` (paved yards), `soil`, around
  the square also real asphalt yards (`parking`).
- **Colour of the ground** (`tint.json`, made by `tools/world/tint.py`, only at home): for every 8 m in the square and every 16 m around it, how the real ground differs from the middle colour of its kind: red earth in the
  school yards, brown scrub behind the beach, paler lawns. Measured where no house, crown, shadow or car covers it.
- **Ground:** road and car parks 0, everything beside them 0.14, sand from 0.14 at its edges up to 0.5 and down to -0.3 at the water. It goes on under the houses. In the square no triangle crosses
  a line of the 100 m grid (x and z multiples of 100).
- **Water:** the first mesh of the layer `water` is the sea, a **second one holds the lakes** (surface -0.35, calm, no surf). The largest lies in the park, x -352 to -226, z 127 to 286.
- `court` is also the running track beside the boulevard (x -90 to 35, z -600 to -150; it should be brick red) and the ring of seats of the round theatre.
- `walks`: a way over a street has kind 1 whether bars are painted there or not.
- `marks`: `heading` is the driving direction (for lines: along the line), `length` along it, `width` across. A row of give-way triangles is one mark.
- `lanes`: `yield` never forms a circle. It lists the ways that cross or join this one and go first; look back from them for cars on their way there. Every lane has a `next`, nobody has to vanish.
  Turning places lie outside the square or at the ends of long dead ends.
- `props`: lamps, bus stops, signs and bins look at the road; awnings and scaffolds away from their wall; traffic lights at the drivers who wait; benches where a sitting person looks.
  A **landmark** is a prop, too (`amphitheatre`, `culture_hall` …); the house that it draws has `own: true` and stays in the list as walls.
- `trees`: `scale` (0.4 to 1.9) is the real width of the crown divided by the width of the model: ficus 7.2 m, broadleaf 6.2, date palm 7.4, Washington palm 3.5, olive 4.6, cypress 2.4, bush 1.84, eucalyptus 7, sycamore 9,
  pine 6, bougainvillea 2.6. The sixth number is the colour of the crown in the sun, 0xRRGGBB with 32 steps a channel, 0 where nobody has measured it (palms and hedges set by rule).
- `parking`: the order says what is filled first: in the square every street with as many cars as in reality (1,800 places are taken at the start), then whole rows in the car parks; around the square the nearest ones; free places come last. A fourth number 1: a bus stands there.
- `areas` has one `market`: an open square between the shops of the centre (290, 487) with stalls under sunshades.
