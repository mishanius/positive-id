# Positive ID

A game for the browser. You are the camera operator of a drone that circles over a coastal city modelled on Ashdod. Armed terrorists move
among ordinary people, on foot and in cars. Zoom in, find them, be sure, lock, fire, and hold the laser on the target for the ten seconds the
missile needs. If the target slips behind a building, the missile misses. If more than three unarmed people are killed, the mission is lost.

Day camera, thermal white hot, thermal black hot. TypeScript, three.js, WebGL2, static files only.

**Play:** https://mishanius.github.io/positive-id/

```
npm install
npm run dev
npm test
npm run build
```

The design is in [docs/design.md](docs/design.md), the interfaces between the parts are in [src/contracts.ts](src/contracts.ts). Map data ©
OpenStreetMap contributors.
