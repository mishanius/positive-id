# Positive ID: design

A browser game. You are the camera operator of a drone that circles over a coastal city modelled on Ashdod. Armed
terrorists move among ordinary people, on foot and in cars. Zoom in, find them, be sure, lock, fire, and hold the laser on
the target until the missile arrives.

**What makes it good:** the picture. It has to look like real footage from a drone's stabilised camera, by day and in
thermal, and stay sharp and rich when you zoom from a whole district down to one person on a pavement.

## 0. The feeling: you operate the camera, and it is easy

The screen **is** the camera picture, from the first second of a mission to the last. No view from outside, no drone to look at, no map to click on. And it is
**light and easy** to use, for somebody who has never played such a game:
- **The camera goes where the mouse goes,** at once and smoothly, slower the further you zoom in. No weight, no lag to fight. Let go, and it holds its spot of ground.
- **Zoom is quick and always sharp.** Changing the picture (day, white hot, black hot) is instant. Brightness sets itself.
- **Few controls:** mouse, wheel, click to lock, space to fire, 1 2 3 for the picture, Q and E for the drone's circle. Nothing else is needed.
- **The lock helps:** a click near a person or a car is enough, it holds on calmly, through a tree or a lamp post too; only a building in the way breaks it.
- **The game helps you to be sure:** keep the cross on an armed man for a second when zoomed in, and the radio says "Weapon confirmed."
- **It starts easy** and gets harder slowly: the first missions have few people, open streets, armed men who show their weapons, plenty of missiles and time.
- The picture lives: the drone circles, the view slowly turns, houses slide in front of what you are watching.

## 0b. Made for the phone

The game is played **on a phone**, in the browser, upright or sideways, with the thumbs. A computer works too, but the phone decides. Reference phones: Galaxy S22 (1080 x 2340,
120 Hz) with Chrome and iPhone 17 Pro with Safari; a four year old middle-class phone still has to run it.
- **Both ways of holding it.** Upright is as good as sideways; nobody is asked to turn the phone. The picture fills the whole screen under the notch and the bars.
- **Fingers:** one finger drags the city under the cross, like a map (the ground sticks to the finger). Two fingers zoom around their middle. **A tap on a person or a car
  locks it.** One large round button fires; it sits under the right thumb. Smaller ones: the three pictures, unlock, the drone's circle left and right, and a zoom slider under the left thumb, so
  one hand is enough. Every button is at least 48 x 48 CSS pixels, with 8 between them.
- **Zoom means the short side** of the screen: at the narrow end a standing person is at least 110 CSS pixels tall on a phone held upright too. In code: `short` is the
  field of view across the short side (0.45 to 30 degrees); the vertical `fov` of the camera follows from it and from the shape of the screen.
- **Cool and even:** 30 pictures a second on phones by default (60 can be chosen), never more than 60 on a computer; 20 behind the menu, 0 when the page is hidden. The size of the picture
  adapts before the rate drops. Ten minutes of play must not make the phone hot.
- **Light to load:** see chapter 0e; graphics memory under 350 MB on a phone (textures at 512 there); no more than 900,000 triangles and 200 draw calls in the worst view on a phone.
- **A page that behaves like an app:** no scrolling, no page zoom, no text selection, no pull to refresh; safe areas; `100dvh`; web app manifest and icons for the home screen; the screen stays on while playing; pause when
  the page is hidden or a call comes in; sound starts with the first tap; small vibration on lock and hit where the phone offers it.
- Never a blur filter of the page over the moving picture: it makes phones slow and hot.

## 0c. Hints on the small map

Finding somebody in a whole city is too hard without help. So the small map always shows **areas in which armed people are thought to be**: soft round areas, never the exact
point. One area for each armed man or group; it is gone when nobody in it is left. A tap on the small map takes the camera there. The rest is the player's eye.

## 0d. A bigger city around the centre

The centre (1.2 x 1.2 km) is the playing area, in full quality. **The city goes on around it:** many more houses, streets, trees, parked cars and some traffic, out to 1.6 km from the middle, where the
camera may look, and as scenery to the horizon behind that. Outside the centre everything may be simpler and lighter, but it must look complete and lived in: no empty ground, no border, no change of
colour or light at the edge. Armed people stay in the centre.

## 0e. Loading: five times faster

Measured on 31 December with the version of 21:50, first visit, over the real line, until Start works: **15.8 s in Safari** (iPhone simulator; 9 s of it waiting for files), 24 s on the slow test
computer. 111 files, one after the other, about 0.3 s each before the first byte comes; then shaders, unpacking and preparing. A second visit within ten minutes: 5 to 7 s. GitHub lets a phone keep files for ten
minutes only, so later visits are slow again.

**Goal: from opening the address until Start works at most 3 s on the first visit and 1.5 s on every later one, in Safari; 5 s and 2.5 s on the slow test computer.** Nothing goes online that is slower than
what is online, and the bigger city must not cost anything. It is measured before every release.

1. **One download.** All that a phone needs before Start is in one pack, at most 7 MB on the line, asked for by the first script in the page, read as a stream and handed out while it still
   arrives. The parts keep asking with `fetch(base + name)`; whoever runs the loading answers from the pack. What is not needed before Start (the ring of the city, thermal, other hours, hits, sounds)
   comes in a second pack while the menu stands. No picture may be larger than the phone shows it.
2. **Nothing is worked out on the phone that can be worked out at home.** Pictures come as finished blocks for the graphics chip (ASTC, with all smaller levels, in arrays): nothing is unpacked, no canvas,
   no `getImageData`, no `generateMipmap`, no loop over texels, noise included. That takes an eighth of the graphics memory too. Models come as finished buffers, not as glb.
   A computer whose chip cannot read ASTC keeps the pictures of today.
3. **Side by side.** Shaders are built while the pack is on its way: materials exist before their data does. The day picture needs as few programs as possible; all others are built while the menu stands.
4. **Kept on the phone.** A service worker keeps the packs and scripts; the page itself is asked for first, so nobody gets an old version while there is a line. Without a line the game still starts.
5. **Something to see at once.** A still picture of the city, in the look of the drone camera, stands behind the menu from the first moment (at most 90 KB); the live one takes its place softly.
6. **The page measures itself:** "Loaded in 3.1 s" in small print on the menu, details in the record and on `last.html`.

What must not be lost: the phone never holds much more than it needs. No piece of work longer than 50 ms at a stretch, memory of the raw data is given back at once, the record names each step. After a fall the next
start is gentle again: one thing at a time, two programs in the air.

## 0f. Straight into the game, twenty levels, and the chase

The player said after the first night: good, but zoomed out the picture looks pixelated; the game must start at once for whoever enters; more levels that get harder, in which armed men blend in with civilians and
move fast between the buildings; and a boss stage inside a level.

### Straight in
- Whoever opens the page is in the game: still picture, then the live one, and level 1 (later: the first level he has not won) runs. No menu, no Start, nothing to tap. A card of two lines lies over the lower part of the
  picture for four seconds ("LEVEL 3: MARKET DAY" and what is asked), while one can already look around and lock. The clock of the level begins with the first touch, or after eight seconds.
- Sound begins with the first touch (browsers want it so). The first steps teach themselves as before.
- The menu (levels, settings, how to play, credits) is behind the pause button. After a level: a short card with the result, and after three seconds or one tap the next level runs. Lost: one tap, the same level again at once.

### Twenty levels
Four chapters of five; each level has a name, an hour, a part of the city (by its plain name), and one new idea. They start easy, and every chapter ends with the chase. Stars: one for winning, one for nobody unarmed hurt, one for
time. What is won stays won (kept on the phone). Level 20 is followed by the endless watch.
- **What gets harder:** more armed men; larger and fewer hint areas; more people around them; less time and fewer missiles; harder light; the radio tells less; more things that look like a rifle.
- **They blend in.** From chapter 2 on an armed man walks like everybody: in the flow of people, in a pair with somebody unarmed, waiting at a bus stop, standing with a group. His weapon is not always seen: under a coat, in a long
  bag, along the leg; now and then he shifts it, opens the bag, looks around: whoever watches him for some seconds sees it. Confirming him by watching is the skill. An unarmed person never does these things.
- **They move fast between buildings.** From chapter 2 on he crosses open ground in a sprint, from door to door, corner to corner, under trees, along walls; waits in cover; goes into a house and comes out at another door after 8 to 20 s. In
  chapters 3 and 4 two of them work together: one looks out, the other runs.
- Nothing may be unfair: every armed man can be seen for at least a third of the time; every level can be won by somebody who has won the one before.

### The chase (levels 5, 10, 15, 20, and shorter ones inside 3, 8, 13, 18)
1. **ALERT.** In the middle of the level the radio breaks in: a wanted man leaves a house in seconds. A point on the map and an amber arrow with the distance. "GO!" A bar of 15 s (10 s in the last chapter) runs out. The player drags, flies
   over the map, or taps the arrow.
2. **THE DOOR.** When the cross is near the point in time, the man comes out of the door, **marked** (a thin red bracket with WANTED). He walks, then runs to a car that waits with its engine on, and gets in. Too late: he is already in the car,
   and only the radio tells colour and kind of the car and where it goes.
3. **THE CAR.** As soon as he is in, the **mark is gone**. The car drives off fast: through the streets, overtakes, turns at the last moment, takes side streets, hides for seconds under trees or behind a tower, mixes with cars of the same kind
   and colour. The lock is not given in this phase: **the player follows by hand**, and the camera helps only a little (the ground under the cross slows with the car when it is near). A bar "FOLLOW" fills while the cross is near the car (12 s in
   all, more later) and empties slowly when it is not. Lost for longer than 10 s: the radio gives one report (street, direction); lost again: he is away, and the level goes on without this star.
4. **APPROVED.** When the bar is full, the radio says it: "Confirmed. You are cleared to engage." Lock and FIRE are free. Ten seconds of flight, the car still drives: the laser must stay on it, houses can come between, people can be near
   (STEER AWAY as always; then he may fire again).
5. **Hit:** a larger explosion, slow picture for a second, WANTED MAN STOPPED, and a star. Firing at a wrong car or before the approval is not possible in phase 3.

## 1. Rules of the game

1. The player sees only through the camera: a wide view of the city down to a 15 m wide patch of street.
2. Three pictures: **day**, **thermal white hot**, **thermal black hot**.
3. Armed people walk or ride in cars. Nothing marks them: the player has to see the weapon. Ordinary people carry things that
   look similar from above: umbrellas, brooms, guitar cases, surfboards, tubes, folded beach chairs.
4. A missile takes **exactly 10 seconds** to arrive. It flies to the laser spot under the cross.
5. **Lock:** the camera follows the target by itself. If a building, or anything else, comes between the drone and the target,
   the lock breaks, the laser lies on the building, and the missile misses. By hand or by lock: the cross has to stay on the
   target until the end. Turning the laser away on purpose is allowed and useful, when people walk into the danger area.
6. The blast kills people in the open within about 5 m, walls protect. A hit car is destroyed with everybody in it.
7. **More than 3 unarmed people killed: the mission is lost.** All armed people stopped: won.
8. Few missiles, and fuel for a limited time.

No children among the people. No blood, no gore. No real organisations, flags, logos, brands or unit names anywhere.

## 2. The city

- Real map of central Ashdod from OpenStreetMap: outlines of buildings, streets, roundabouts, parks, the coast. About 1.2 x 1.2 km in
  full detail, simple scenery around it to the horizon, the sea in the west.
- **How it looks from above:** pale cream, white and sand-coloured apartment blocks of 4 to 9 floors and towers of 12 to 25; flat
  roofs, whitened or grey, full of solar water heaters (a white tank beside a dark tilted panel, dozens on every roof), water
  tanks, air conditioners, stair heads, antennas, parapets; stacked balconies, shutters, laundry screens; wide boulevards with
  date and Washington palms, roundabouts with lawns, dense dark-green ficus along the pavements; kerbs painted red-white and
  blue-white; pavements of small grey, red and sand pavers; many parked cars, most of them white, silver or grey; big green
  recycling bins; playgrounds with shade sails; school yards with courts; a promenade and a wide beach of yellow sand.
- **Wall colour families** (`Building.colour`): 0 white plaster, 1 cream, 2 warm sand, 3 pale grey, 4 cream with stone-clad lower
  floors, 5 white with grey bands, 6 pale peach, 7 exposed grey concrete.

## 3. The picture

### Camera
Long telephoto from 1,200 to 2,200 m, looking down at 30 to 65 degrees, slowly circling. Straight lines stay parallel: everything
looks compressed. Very small stabiliser drift, never shake for effect except when the own missile hits. The zoom is continuous,
36 down to 0.45 degrees; at the narrow end a standing person is 110 to 150 pixels tall on a 1080 line picture.

### Day
- Sun and sky with correct brightness, one crisp sun shadow fitted to what the camera sees, contact shade in corners, bounce light from
  bright ground. Long shadows in the morning and at dusk: from above, people are read by their shadows.
- Air between camera and ground: a light blue-grey veil, stronger with distance and in dust. Blacks are never pure black.
- Surfaces with real structure at every zoom: aggregate, cracks, repairs, oil and tyre marks on asphalt; single pavers with
  joints; sand with footprints; roofs with seams, puddle stains and dust. No visible tiling, no flat colour anywhere.
- The camera itself: slight softness, a little sensor grain, restrained highlights, a trace of sharpening. No heavy vignette, no fake
  scratches, no film look.

### Thermal
Thermal is **not** a grey filter over the day picture. Every surface has a temperature, and the picture shows temperature:
- **Hot:** faces, hands, then clothed bodies; bonnets, exhausts and tyres of cars that have just driven; air conditioners;
  street lamps; fire. **Warm by sun:** asphalt, roofs, sunlit walls (shade stays cool, so shadows are visible as cool shapes, and
  a car that just left leaves a cool patch). **Cool:** trees, grass, water, glass that mirrors the cold sky, a rifle against a warm body.
- By night the ground and the walls give back the day's heat slowly; people and engines stand out strongly.
- The sensor: 640 x 480-like softness, automatic contrast on what is in view, fine noise, a faint fixed column pattern, light halos
  around very hot things. White hot and black hot are the same picture inverted. No sky glow, no bloom like in games.

### Hit
The missile is a short streak in the last second. A white flash, a fast ball of dust with a shock ring along the ground, a dark core, then
slow drifting smoke with sun on one side; small debris; a scorched, cratered patch stays. Cars burn. In thermal the flash blinds the
sensor for a moment and the contrast recovers.

## 4. Look of the interface
Thin, precise, quiet. B612 Mono (an open cockpit typeface), white and one accent, a dark outline so it reads over every picture.
An open cross in the centre, a gate of four corners around a locked target, a ring that closes around the cross in the ten seconds of
flight. Words a player understands: `LASER ON: HOLD THE CROSS`, `VIEW BLOCKED`, `LOCK LOST`. Always in view: missiles left, armed
left, **unarmed killed 0 / 3**, time left, camera mode, zoom. A small map with the piece of ground in view.

## 5. Missions
1. **First light**: morning, long shadows, quiet streets, three armed men on foot.
2. **Rush hour**: noon, heavy traffic, two cars with armed men, two on foot.
3. **Market day**: afternoon, crowds, many harmless look-alikes, five armed men.
4. **Blackout**: night, no street light, thermal needed, five on foot, one car.
5. **Dust**: a yellow dust day, day camera nearly blind, six armed men, two cars.
6. **Endless watch**: it gets harder until you lose.

## 6. Technology
- TypeScript, Vite, three.js on WebGL2. Static files only, so any web server will do. Works in current Chrome, Safari, Firefox and Edge.
- `src/contracts.ts` holds every interface between the parts.
- `src/sim` is pure logic without graphics, the same seed gives the same run, and it is tested in Node.

| Folder | What |
|---|---|
| `src/sim` | people, traffic, armed men, drone and camera, lock, laser, missile, blast, questions about the world |
| `src/game` | missions, score, states |
| `src/view` | city, people, cars, light, day and thermal picture, explosions |
| `src/ui` | HUD and menus |
| `src/audio` | sound |
| `tools/world`, `tools/people`, `tools/models` | offline: make the files in `public/` |

**Budget:** chapter 0b for phones. A computer may use twice as much: up to 2.5 million triangles and 350 draw calls in the worst view, 45 MB of download altogether, 700 MB of
graphics memory. A slower machine gets fewer pixels first, then simpler shadows, never fewer people.

## 7. Credits
Map data © OpenStreetMap contributors (ODbL), shown on the title screen. Every model, texture, sound and typeface is listed with
its author and licence in `CREDITS.md`; only licences that allow use in a public game.
