# Credits

## The map

| What | Source | Licence | Link |
|---|---|---|---|
| Buildings, streets, paths, coast, parks, crossings, bus stops, mapped trees and benches | OpenStreetMap contributors, read through the Overpass API | Open Database License (ODbL) 1.0 | https://www.openstreetmap.org/copyright |

`public/world/city.json` and `public/world/ground.bin` are made from this data by `tools/world` and are available under the same licence (ODbL 1.0).
Shown in the game: "Map data © OpenStreetMap contributors".

Heights, trees, parking bays, furniture, marks and lanes that the map does not know are made up by the scripts.

## People

| What | Author | Licence | Source |
|---|---|---|---|
| Bodies, faces, clothes, skeletons and recorded movements of all people in `public/people` | Microsoft Rocketbox Avatar Library, Copyright (c) 2020 Microsoft | MIT | https://github.com/microsoft/Microsoft-Rocketbox |

Changed for this game: fewer triangles and bones, clothes and hair reduced to grey so that the game can colour them, shade baked in, movements cut into loops
with corrected feet, chest rigs and a face mask added, all movements with a weapon, an umbrella or a load built new over the recorded legs.

All carried things (rifle, launcher, machine gun, umbrellas, guitar case, broom, surfboard, tube, beach chair, bags, backpack) are modelled for this game by
`tools/people/things.py`.

### Text of the licence that has to go with it

MIT License

Copyright (c) 2020 Microsoft

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Textures, cars, trees, street and roof things

### Cars (public/vehicles)

All changed: cut out of the pack, scaled, windows with seats added, number plates without text, new picture baked, simpler levels made.

| In the game | Model | Author | Licence | Source |
|---|---|---|---|---|
| hatchback, compact, sedan, wagon, suv, offroad, minivan, pickup, taxi | Generic passenger car pack | Comrade1280 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | https://sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5 |
| van, bus | Generic civil service vehicles pack | Comrade1280 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | https://sketchfab.com/3d-models/8ff2a13f30914932a70c7950cfa58465 |
| truck | Light Commercial Truck '07 | Daniel Zhabotinsky | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | https://sketchfab.com/3d-models/3be03b6a43aa41898c9ca806b8787052 |
| scooter | Yellow scooter | Pavlo_Holubov | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | https://sketchfab.com/3d-models/77a6c9b31b644a089decc7c7cbe61eb8 |

The files came through the Objaverse collection (allenai/objaverse), which keeps the licence of every model.

### Textures (public/textures)

All CC0 (public domain): no credit is needed, but it is deserved. Changed: colour and brightness set, large blotches taken out, WebP.

| In the game | Scan | Author | Source |
|---|---|---|---|
| asphalt | Asphalt023L | ambientCG (Lennart Demes) | https://ambientcg.com/a/Asphalt023L |
| asphalt_worn | asphalt_02 | Rob Tuytel | https://polyhaven.com/a/asphalt_02 |
| concrete | Concrete046 | ambientCG (Lennart Demes) | https://ambientcg.com/a/Concrete046 |
| concrete_rough | Concrete040 | ambientCG (Lennart Demes) | https://ambientcg.com/a/Concrete040 |
| pavers_grey | concrete_pavers_02 | Amal Kumar | https://polyhaven.com/a/concrete_pavers_02 |
| pavers_red | PavingStones135 | ambientCG (Lennart Demes) | https://ambientcg.com/a/PavingStones135 |
| pavers_sand | concrete_pavers_03 | Charlotte Baglioni | https://polyhaven.com/a/concrete_pavers_03 |
| grass | Grass004 | ambientCG (Lennart Demes) | https://ambientcg.com/a/Grass004 |
| grass_dry | Ground037 | ambientCG (Lennart Demes) | https://ambientcg.com/a/Ground037 |
| soil | dirt_floor | eye-candy.xyz | https://polyhaven.com/a/dirt_floor |
| sand | Ground054 | ambientCG (Lennart Demes) | https://ambientcg.com/a/Ground054 |
| sand_ripples | aerial_beach_02 | Rob Tuytel | https://polyhaven.com/a/aerial_beach_02 |
| plaster | white_stucco | Amal Kumar | https://polyhaven.com/a/white_stucco |
| stone_cladding | sandstone_blocks_08 | Rob Tuytel | https://polyhaven.com/a/sandstone_blocks_08 |
| roof_bitumen | bitumen | Rob Tuytel | https://polyhaven.com/a/bitumen |
| roof_white | Concrete045 | ambientCG (Lennart Demes) | https://ambientcg.com/a/Concrete045 |
| roof_tiles | clay_roof_tiles_02 | Amal Kumar | https://polyhaven.com/a/clay_roof_tiles_02 |
| gravel | Gravel022 | ambientCG (Lennart Demes) | https://ambientcg.com/a/Gravel022 |
| court | Asphalt029A | ambientCG (Lennart Demes) | https://ambientcg.com/a/Asphalt029A |
| metal | box_profile_metal_sheet | Amal Kumar | https://polyhaven.com/a/box_profile_metal_sheet |
| sky/clear | kloofendal_43d_clear_puresky | Greg Zaal | https://polyhaven.com/a/kloofendal_43d_clear_puresky |
| sky/partly_cloudy | kloofendal_48d_partly_cloudy_puresky | Greg Zaal, Jarod Guest | https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky |

`water_n`, all trees (public/trees) and all street and roof things (public/props) are made by the programs in this folder and are part of this project.

## Interface and sound

### Typefaces

| What | Author | Licence |
|---|---|---|
| B612, B612 Mono, https://github.com/polarsys/b612 | The B612 Project Authors | SIL Open Font License 1.1 (text in `public/fonts/OFL.txt`) |

### Sounds

All recordings are in the public domain (CC0 1.0). They were cut, filtered and mixed for the game.

| What | Author | Licence |
|---|---|---|
| Engine: cabin of a single-engine turboprop in flight, https://freesound.org/s/696392/ | Marschal | CC0 1.0 |
| Air: rushing air, https://freesound.org/s/454072/ | kyles | CC0 1.0 |
| Launch: rocket launch, https://freesound.org/s/854476/ | qubodup | CC0 1.0 |
| Impact: explosion in a city, far away, https://freesound.org/s/613560/ | Garuda1982 | CC0 1.0 |
| Lock: double beep of a camera, https://freesound.org/s/740670/ | qubodup | CC0 1.0 |
| Laser and pilot's radio key: relay clicking, https://freesound.org/s/876593/ | Mihacappy | CC0 1.0 |
| Change of the camera: relay, https://freesound.org/s/740252/ | JoontheFloof | CC0 1.0 |
| Radio key: walkie-talkie, end of transmission, https://freesound.org/s/760245/ | LukaCafuka | CC0 1.0 |
| Radio noise: walkie-talkie squelch, https://freesound.org/s/759967/ | LukaCafuka | CC0 1.0 |
| Radio end: end of a radio transmission, https://freesound.org/s/47646/ | ReadeOnly | CC0 1.0 |
| Buttons: Interface Sounds, https://kenney.nl/assets/interface-sounds | Kenney | CC0 1.0 |

The two radio voices are synthetic and were made for this game. The icons and drawings are our own.

## Software

three.js, © three.js authors, MIT licence, https://threejs.org

## MIT licence (three.js, Microsoft Rocketbox)

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright
notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
