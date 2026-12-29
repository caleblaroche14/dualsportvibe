# Dual Sport

A dual sport motorcycle simulator in the browser. Three.js for graphics, its own physics.

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # physics regression tests, including automated laps
npm run build
```

Controls are on the start screen (Esc). Keys are defined at the top of `src/input/input.ts`.

## Layout

| Path | What it does |
| --- | --- |
| `src/physics/` | The simulation. No DOM or rendering, runs in Node. |
| `src/physics/specs.ts` | Bike definitions. Add a bike by adding an entry. |
| `src/physics/motorcycle.ts` | Rigid-body dynamics, suspension, contact, crashes |
| `src/physics/tyre.ts` | Combined-slip tyre with camber thrust |
| `src/physics/drivetrain.ts` | Engine, clutch, gearbox |
| `src/physics/rider.ts` | Balancing, body movement |
| `src/physics/world.ts` | The `World` interface the bike rides on, and ground types |
| `src/world/` | Editable heightfield, demo track generator, terrain mesh, scenery |
| `src/editor/` | Sculpting tools, 2D heightmap, image import/export, saving |
| `src/v3/bike.ts` | MAIN PHYSICS: the raw bike (`BlendBike extends Motorcycle`) with a rider who leans it for you. Their hold on the lean is limited and fades as a tyre slides, so lowsides, highsides and loop-outs come from the raw physics. Tune it in `BLEND` |
| `src/physics/motorcycle.ts`, `rider.ts` | The bike itself, and REAL/IMPOSSIBLE, where you work the bars and your weight by hand. H or the menu swaps the two. `npm test` leaves out REAL/IMPOSSIBLE riding |
| `src/world/hillclimb.ts` | Random hillclimbs. `planHill(seed)` decides the pitches, flat spots, creek crossings, rocks and trees; `buildHill` makes the ground. One seed is always the same hill, which is how a ride shares it |
| `src/world/hillDesign.ts` | Hills you build: sections with a steepness, length, bend and trouble, turned into the same plan a random hill uses. Also hill codes for sharing, and the saved list (`my-hills` in localStorage) |
| `reversed` in `src/race/course.ts` | Any hill from the top down (1 swaps ends), with its own times. Built hills are rebuilt with their jumps turned round |
| `src/editor/hillBuilder.ts`, `hillView.ts` | The hill builder's panel, handles and side view, and its live 3D preview. The preview runs `buildHill` in draft mode, so what you see is what you ride |
| `src/phone.ts`, `src/input/touch.ts` | Phones only (`PHONE`): on-screen controls feeding the same inputs as the keys, a phone layout (`.phone` in `style.css`) and lighter drawing. Everything else is untouched elsewhere |
| `src/ui/miniMap.ts`, `bigMap.ts` | The round, heading-up mini map, always on screen. A click or K opens the fullscreen one, which pauses the ride: drag, scroll to zoom, north up |
| `src/world/endlessRoad.ts` | Flat road that never ends; scenery repeats every `REPEAT` metres and hops along with the bike |
| `src/world/mountain.ts` | The mountain trail. `PEAK` sets its height and spread, `SIDES` how the trail zigzags down each side, `GRADE` how steep it may get, `SPRINGS` where streams start. Fords appear wherever a stream meets the trail. Change the number in `MOUNTAIN` in `src/editor/storage.ts` when you reshape it |
| `src/world/trees.ts` | The tree kinds (`SPECIES`), grown in code, and `Forest`, which draws them. Add a kind to `SPECIES`, then plant it in `pick` in `mountain.ts` |
| `src/world/grass.ts`, `birds.ts` | Undergrowth that follows the rider, and the flocks overhead |
| `src/world/life/` | Animals and undergrowth, in Graphics V2 and later. `undergrowth.ts` decides what grows where (`ROOM`, `odds`), `herds.ts` who lives where and how close you can get (`BANDS`), `load.ts` unpacks `life.bin`. `npm run life` grows that file again (`tools/growLife.mjs`) |
| `src/graphics/` | Graphics V2, next to V1's original look. J or the menu swaps them live. V2 only adds to materials while it's on (`enhance` and `twoLooks` in `materials.ts`), so V1's shaders stay as they were. `settings.ts` holds the sliders and what each level means, `weather.ts` how the weather changes (`WEATHER.now`, with `gSkies` and `gWet` in the shaders), `rain.ts` the drops, splashes and lightning, `glsl.ts` the sky, clouds and haze everything shares, `bake.ts` the ground textures (drawn on the graphics card at start), `post.ts` contact shading, glow and the last frame that water mirrors, `water.ts` V2's water, `world.ts` ties it together |
| `src/graphics/v4/` | Graphics V4, the default: `trees.ts` unpacks the grown trees and photographs each from eight sides at start-up, `forest.ts` draws whole trees nearby and those pictures further off (and for shadows), `steady.ts` lowers sharpness a little when frames run late. `npm run trees` grows the trees again (`tools/growTrees.mjs`; it uses macOS's `sips`). |
| `src/audio/space.ts` | Where every sound is around your head (`Ears` is the camera, `Spot` is one placed sound), for headphones or speakers |
| `src/audio/bodyAudio.ts` | The rider's body in a crash: slams, helmet knocks, breaking bones, popping joints and sliding, from what `InjuryLog` says happened |
| `src/audio/nature.ts` | Streams, lake, wind and birdsong, by distance and direction |
| `src/world/water.ts` | Moving water for streams and the lake |
| `src/garage/setup.ts`, `src/ui/garage.ts` | Every part, piece of gear and colour, and the screen that picks them. I or the menu opens it |
| `src/render/bike2.ts`, `drz.ts`, `crf.ts`, `lettering.ts`, `bikeParts.ts`, `rider2.ts`, `kit.ts` | The V2 models. `drz.ts` and `crf.ts` are the DR-Z400S and the CRF300L, built from photos of real ones. `kit.ts` bakes many shapes into one mesh so detail stays cheap. V1's are `bikeModel.ts` and `riderModel.ts`; `models.ts` picks |
| `src/traffic/` | Cars on paved roads |
| `src/race/` | Races and the daily challenge: `daily.ts` says what today's is, `course.ts` plans the course and jumps, `run.ts` times it, `board.ts` is the leader board, `view.ts` draws the gates and signs |
| `src/replay/` | `tape.ts` records the last 8 minutes of riding, `replay.ts` and `shots.ts` play it back with cameras and slow motion, `ghost.ts` and `ghosts.ts` squeeze a run down and keep it (in the browser, through `src/store.ts`), `ghostView.ts` draws it |
| `src/tricks/` | Trick scoring (`PAY`, `HOLD`) and its display |
| `src/physics/damage.ts` | What crashes break and what that does (`WRECK`, `WORST`). Only knocks that are part of a crash count |
| `src/graphics/time.ts`, `src/render/headlight.ts` | Day, dusk and night, and the bike's light |
| `src/audio/music.ts`, `music/` | The player's own songs, and songs that ship with the game |
| `src/net/group.ts`, `src/render/riders.ts` | Riding together, in the browser |
| `server/` | Riding together, on the laptop or a server: `host.ts` (the command), `ride.ts` (passes riders along), `races.ts` (the shared board), `admin.ts` (settings, daily challenge, bans), `deploy.ts` and `setup.sh` (put it on a server), `pi-setup.sh` |
| `src/net/rooms.ts`, `src/net/crowd.ts` | Who can see whom on an open server, and riders as things to run into |
| `admin.html`, `src/admin/` | The admin page |
| `src/roads/` | Real places: OpenStreetMap roads, elevation tiles, and the builder that turns them into terrain |
| `src/render/` | Bike and rider models, cameras (add a view to `VIEWS` in `cameras.ts`), dust and tyre tracks |
| `src/audio/`, `public/engine-worklet.js` | Synthesised engine, wind, tyre and impact sound |
| `src/game.ts` | The loop that ties it together |

## Riding together

On the laptop, with everyone on the same network:

```bash
npm run host
```

It builds the game and prints one link for you and one for friends. Keep the window open while you ride.

To go through a Raspberry Pi, the laptop logs in to the Pi with ssh and the Pi passes one port back to it. Copy
`server/pi-setup.sh` to the Pi and run `sh pi-setup.sh` there once, then on the laptop:

```bash
npm run host -- --pi pi@raspberrypi.local
```

For friends outside your home, forward TCP port 8080 on your router to the Pi and add `--address your.public.address:8080`
so the printed link is right. Other options: `--port`, and `--code` to keep the same link each time.

- Today's times and the fastest rider's ghost are kept in `server/data/` on the machine running `npm run host`.
- The link holds the ride code, and anyone with it can join. The connection is plain http, not encrypted.
- Riders can't hit each other. Traffic and the terrain editor are off while riding together, and the host picks the world.

## Your own server

The full guide, from buying a server to undoing an update, is in [docs/server.md](docs/server.md).

An always-on server that anyone can open and ride on, with no link codes and no host. You need a fresh Ubuntu 22.04 or later (or Debian 12 or later) server
with 1 GB of memory that you can log in to with ssh, with ports 80 and 443 open. From this folder:

```bash
npm run deploy -- root@203.0.113.7
```

Use your server's own address. Run `npm run deploy` again to update it; it remembers the server. Riders reconnect by themselves, and times, ghosts and settings are kept.
For https, point a domain name at the server and add it once: `npm run deploy -- --domain ride.example.com`.

```bash
npm run admin
```

opens the admin page through ssh, so it's safe without https. With https it is also at `/admin`, and asks for the key in `/var/lib/dualsport/admin.key`.

- To try all of it on this computer: `npm run serve`, then http://localhost:8080. The admin link is printed.
- Riders see whoever is in the same place: the test track (bikes hit each other), the daily challenge (they don't), any other map, and on real roads anyone within 4 km.
- Ground you've reshaped yourself is yours alone. Cars are only there while nobody else is.
- The daily challenge changes at midnight in the time zone of the computer that deployed it.
- Each player's own game works out crashes and times, so a determined cheat can post a false time. Remove it on the admin page.
- On the server: the game is in `/opt/dualsport`, what it keeps is in `/var/lib/dualsport`, and `journalctl -u dualsport` shows its log.

## Menu and daily challenge

`src/ui/menu.ts` is both the title screen and the pause menu, styled in `src/ui/menu.css`; `src/ui/focus.ts` moves round it with arrow keys or
a controller. The tiles' pictures in `src/ui/shots/` were taken in the game. What the daily challenge is comes from the server's admin page when online, and otherwise from `CHALLENGE` in
`src/race/challenge.ts`: a short hill (`down`, `up`, or `either` for a downhill run one day and a climb the next; a new one every day unless given a seed) or Summit Drop.

## Summit Drop

Summit Drop starts beside the mountain's summit. O or the menu takes you there; a crash ends the run, and R goes
back to the start with the clock at zero. The course is the same every day and the board starts fresh each day. Alone, times stay in the browser. Riding
together, the laptop keeps them in `server/data/races.json`. Times come from each player's own game, so the board trusts them.

## Garage

To add a part, add its name to `BIKE_PARTS` or `RIDER_PARTS` in `src/garage/setup.ts` and draw it in `bike2.ts` or
`rider2.ts` (the dirt bikes have their own in `drz.ts` and `crf.ts`). `FITTED` in `setup.ts` says what a bike comes with where that isn't the first choice. Parts never change the physics; the exhaust changes the sound.

## How the physics works

Physics runs at 960 Hz. The bike has 6 chassis degrees of freedom plus steering, two
suspension strokes, two wheel spins, the crank and a moving rider mass.

- Steering is manual. The keys turn the bars (`BARS`), and the lean that follows is physics: at speed the bike
  falls the other way, so the player has to countersteer into and out of every turn.
- A key gives the same limited push on the bars (`BARS`) at every speed and lean. Tyre forces, trail and gyroscopics
  decide how far they turn. No key means free bars: by default nothing centres or balances the bike.
- The menu sliders (`src/ui/prefs.ts`, saved in the browser) set `HELP`: balance help, torque control, sensitivity, extra push at speed.
- Balance help (`autoLean`, tuned in `AUTO`) only leans the rider's body, plus a foot down when slow. It never touches the bars, gas or
  brakes. At full it pushes much harder than a real body could. The lean keys then set how far the bike should lean.
- Torque control holds back gas to stop wheelies and wheelspin. At 0 the throttle goes straight to the engine.
- Lean keys move in steps (`src/input/notches.ts`): tap for one step that stays, hold to lean all the way (letting go sits back up), both together to sit up.
- Backflips (MAIN PHYSICS, `flip` in `src/v3/bike.ts`, tuned in `BLEND.flip`): gas and weight back in the air, with at least `air` seconds left before landing. Let go and the rider brings it round to land.
- With the sliders off, no bike has traction control, wheelie control or ABS.
- Helpers that act as outside forces: a foot-down force below about 9 mph and a small body-control torque while a
  weight key is held with the front wheel off the ground. Its size is `air` in `SPORT`.
- The old automatic countersteering is still there as the `balance` assist (off by default, tuned by `STEER`).
- Wheel spin and crank momentum are traded with the chassis, so gas in the air lifts the
  nose and rear brake drops it.
- The brake (S, LT, or Brake on a phone) works both wheels. Space, A or Skid locks just the rear, for sliding the back out.
- A tyre dragged slower than the ground digs into dirt (`DIG` in `motorcycle.ts`), so first gear holds the bike back on hills
  too steep for plain grip. The rider's hips go back on a steep descent by themselves.
- Tyres share one grip budget between driving, braking and cornering.

Frame: x forward, y up, z right. SI units throughout.

Mass, geometry and gearing are close to published figures. Inertias, damping and torque
curves are estimates. Press G while riding to tune them live.

## Real roads

The game opens by asking where to ride (or skip to a demo). Pick a place there or in the menu and `src/roads/` builds it in a web worker:

1. `tiles.ts` downloads OpenStreetMap vector tiles from OpenFreeMap (roads, woods, water, buildings) and puts the road junctions back; `osm.ts` reads them. `elevation.ts` downloads Terrarium
   elevation tiles (OpenStreetMap itself has almost no heights).
2. `build.ts` resamples the heights to a 1 m grid, then grades each road: smoothed, limited to a realistic
   slope for its class, matched at junctions, and carved into the hillside. Limits are in `MAX_GRADE`.
3. `roadMesh.ts` drapes pavement and paint on top. Dirt and gravel are surfaces in the terrain; `src/world/lanes.ts` tells V2 where the middle of a dirt road is, for its ruts.

Vermont and New Hampshire also publish the legal class of every road. `classes.ts` asks the state's own map service (VTrans, NHDOT)
which are Class 4, Class VI or legal trails, matches them to the OSM roads, and adds the ones OSM lacks. If a state's
service is down the place still loads, without classes. The menu offers two places to start: Eagle Ledge Trail near Worcester, VT (`VERMONT` in `src/ui/menu.ts`) and West Hill Road in Montgomery, VT (`PLACES`).

### Wild land
The land has two versions. **Wild** is the default; Settings > Land switches to **Original**. Shared rides always use Wild, so everyone has the
same ground. `src/world/rough.ts` holds what the mountain and the real roads share: `roughen` (lumps, washed-out edges, gullies, stones),
`hollow` (puddles and ponds) and `woodAt` (glades, thickets, old groves). Everything is worked out from the place itself, so it's the same every time.
- Real roads: `springs` in `src/roads/build.ts` finds small streams the map leaves out by following the slopes, and `fords` dips trails to meet them.
- The mountain: `WILD_SPRINGS` adds streams. Summit Drop, and the ground, stones and boulders of the random hills, are the same in both versions, so times still compare.
- Your own edits to the mountain are saved separately for each version.

### Wind
Settings > Wind picks calm, breeze, windy or gale, or leaves it to the weather. The wind has a speed in m/s and a direction, veers slowly and comes in gusts
(`src/graphics/weather.ts`). `WIND` and `SWAY` in `src/graphics/glsl.ts` bend trees, leaves and grass; rain, dust and clouds go the same way.

### Mud and puddles

Tyres dig up the ground for real in Graphics V2 and later. Wherever a wheel goes, `src/world/dig.ts` lays a 2 m tile of 3 cm cells over the coarse land and keeps how high the soil is in each: what's scraped
out of a rut is heaped beside it, and steep sides slide. The newest 250 tiles are kept (96 on phones). `src/render/spray.ts` throws the soil, dust and water, and what each kind of ground does is in its `SOIL` table.
Splashes are spheres added up into one smooth surface by `src/graphics/fluid.ts`. None of it changes grip. The one effect on the ride is that a tyre spinning on the spot sinks into its own hole (`MIRE.hole` in `src/physics/mud.ts`).

Unpaved legal trails and Class 4 / VI roads are mostly firm. `Region.muddy()` in `build.ts` softens random stretches, dips and level spots and digs
hollows there; plain OSM tracks get less of it. `src/physics/mud.ts` (`MIRE`) sinks the wheels, ploughs, takes grip and flings mud. `src/world/mire.ts` keeps
the water level in each hollow and where wheels have churned the ground. `src/world/puddles.ts` draws the water, `effects.ts` the ruts.
Rain comes from Graphics V2's weather, so puddles only fill with V2 graphics on.
About one puddle in a hundred is a deep pond, always on a trail, that holds water even in dry weather (`DEEP` in `src/world/mire.ts`). Water drags on each wheel, more with depth and
with the square of speed (`FORD` in `src/physics/mud.ts`): ride in slowly and you get through, hit it fast and it can throw you over the bars.

Width, surface and class come from OSM tags, with defaults in `CLASS` and `surfaceOf`. The ground is a
heightfield, so tunnels are left out and a bridge over another road becomes a level crossing.

Place search uses Nominatim and the picker shows openstreetmap.org tiles. These are free shared services with
usage limits: fine for personal use, but host your own or use a paid provider before launching publicly.
Map data is © OpenStreetMap contributors (ODbL), and that credit has to stay visible.

V4's trees are grown with [EZ-Tree](https://github.com/dgreenheck/ez-tree) (MIT), including its bark and leaf pictures, and slimmed with [meshoptimizer](https://github.com/zeux/meshoptimizer) (MIT). Neither library ships with the game, only what they made.

The animals come from [threejs-procedural-animals](https://github.com/majidmanzarpour/threejs-procedural-animals) (MIT), the boulders from [SeedRock](https://github.com/reed-soul/SeedRock) (MIT), the ferns, leafy plants and fallen logs from [jungle-trail](https://github.com/StarKnightt/jungle-trail) (MIT), and the flowers, mushrooms and stumps from [low-poly-asset-packs](https://github.com/flo-bit/low-poly-asset-packs) (CC0). Those don't ship either.

## Crashes

- `src/physics/ragdoll.ts`: the thrown rider, 13 bodies and 12 joints with human ranges of motion, stepped with the bike. It
  hits the ground, trees and the bike, and pushes back on the bike. Starts from the riding pose (`seat.ts`) and speed.
- `src/physics/injuries.ts`: injuries from measured contact force, joint bending, head acceleration and slide energy. The neck uses the crash-test neck injury number (push or pull plus bending). Each injury has a level and the weeks before you could ride. A head hit hard enough to knock the rider out (`out`), or injuries they wouldn't survive (`dead`), black out the screen until you restart.
  Limits are tables at the top, rounded from impact research. A game estimate, not medical advice.
- `src/ui/injuryPanel.ts`: the body diagram and list.
