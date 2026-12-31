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
- **Light to load:** the first playable picture after at most 30 MB; graphics memory under 350 MB on a phone (textures at 512 there); no more than 900,000 triangles and 200 draw calls in the worst view on a phone.
- **A page that behaves like an app:** no scrolling, no page zoom, no text selection, no pull to refresh; safe areas; `100dvh`; web app manifest and icons for the home screen; the screen stays on while playing; pause when
  the page is hidden or a call comes in; sound starts with the first tap; small vibration on lock and hit where the phone offers it.
- Never a blur filter of the page over the moving picture: it makes phones slow and hot.

## 0c. Hints on the small map

Finding somebody in a whole city is too hard without help. So the small map always shows **areas in which armed people are thought to be**: soft round areas, never the exact
point. One area for each armed man or group; it is gone when nobody in it is left. A tap on the small map takes the camera there. The rest is the player's eye.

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
