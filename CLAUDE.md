# Driftwing: notes for agents

Calm, painterly bird-gliding game. Vite + TypeScript (strict) + Three.js, Web Audio, no assets.
The design and decisions log live in `docs/DESIGN.md`. Read it before changing feel, visuals or audio.

## Commands

- `npm run dev`: dev server (http://localhost:5173). `?debug` opens the lil-gui tuning panel (all of `Config`) and stats.
- `npm run check`: typecheck, lint, tests and production build. Run it before every commit.
- `npm run typecheck` / `npm run lint` / `npm test` / `npm run build` / `npm run preview` / `npm run format`
- `node scripts/shot.mjs <url> <out.png> [waitMs] [clickSelector] [w] [h]`: one headless screenshot.
- `node scripts/social.mjs [baseUrl] [query]`: regenerate the picture a shared link shows (`public/social.jpg`).
- `npm run shots`: regenerate README screenshots into `docs/screenshots/` (needs a running server).
- `node scripts/level-shots.mjs <level> [--at x,y,z,yaw,pitch,phase]`: review a level (title, phone, dawn,
  golden, night, altitude shots into `shots/<level>/` + triangle report). New levels: the `new-level` skill.
- URL flags: `?debug`, `?autopilot` (skips the title; a bot flies toward wisps), `?time=0..1` (day phase),
  `?seed=N`, `?quality=low|medium|high`, `?journey=N` (a throwaway journey at N light, never saved), `?level=highlands|city|karst|fjord|jerusalem|canyon|peaks|atoll|ringmoon|maple|salt|dunes|coast|ivy|glacier|bayou|orbit|deep|paper|quilt|hollow|gates|eden`,
  `?unlocked` (every level but the personal ones, plumage and trail open, nothing granted;
  a pill on the title, and it installs as its own app, "Driftwing Unlocked"), `?flock=N` (fly N flock birds, never saved), `?fsprompt` (show the launch fullscreen
  card even if dismissed or automated).
- Screenshot scripts take `CHROMIUM_PATH` to use a system Chromium (e.g. `/opt/pw-browsers/chromium`).
- Automation hooks on `window`: `__dw` (Game, `info()`), `__gp` (Gameplay), `__audio` (GameAudio),
  `__journey` (Journey: lifetime light and unlocks).
- Headless Chromium: on Windows `--use-angle=d3d11` uses the real GPU; elsewhere SwiftShader works but is slow.

## Conventions

- Phone first: most players hold a phone upright. Lay screens out for 320-430 px portrait first
  (iPhone SE 320x568 must fit) and add no new buttons or gestures. Check UI with Playwright's
  `devices['iPhone SE']`, `devices['iPhone 14']`, `devices['Pixel 7']`.

- Changelog: players read `src/core/Changelog.ts` as What's new (in Settings; a dot on the
  title's Settings button glows when a release is unseen). Before ending a session or committing
  work that players will notice (a level, bird, feature, visible fix, feel change), add a line in the game's voice to it: to the
  top entry while that version hasn't reached `main` yet, otherwise as a new entry on top with
  `package.json`'s version bumped to match (minor for something new, patch for fixes and tweaks).
  Date it the day it ships to `main`. Prefix every item with `Feature: `, `Design: `, `Performance: `, or `Bug fix: `. Leave out what players can't see (refactors, tests, tooling,
  the dev channel). Say which line you added (or why none) when reporting back.
- Strict TS, no `any`. Small modules. Comment the _why_ for flight and audio-scheduling math.
- Every tunable number goes in `src/core/Config.ts` (auto-exposed in the debug panel).
- Hot paths (`step`/`frame`/`render`) must not allocate: reuse scratch vectors at module scope, pool objects.
- Pure logic (flight model, noise, progress/flow, loop, music scales/scheduler) stays free of Three scene/DOM
  so Vitest can test it in Node.
- Y is up. Heading is a yaw angle; forward = (sin yaw, 0, cos yaw). Facing +z, the bird's right is -x.
- Colours are authored as sRGB hex; shaders output linear and end with `#include <colorspace_fragment>`.
  Post runs in linear HDR; values > 1 are what bloom picks up (wisp cores, lantern orbs).

## Architecture

- `main.ts`: wires Game + Gameplay + GameAudio + Menu, settings persistence, pause/mute/hints.
- Two channels on one Pages site (`.github/workflows/pages.yml`, same file on both branches):
  `main` at the root for players, `dev` under `/dev/` built with `VITE_CHANNEL=dev`
  (`core/channel.ts`: everything unlocked, no journey saved, its own settings keys, no service
  worker; URL flags still apply). Ship by merging `dev` into `main`.
  Personal stages (a `LevelDef` with `personal`, e.g. Eden, Tal and Hadar's wedding invitation)
  are never in the players' game (listed on `dev` only) and each gets its own build from `dev`
  under `/<id>/` with `VITE_PERSONAL=<id>`: that level alone, the default bird, its own title
  with just Play and the time of day, no journey or unlocks, nothing saved (`Settings` reads and
  writes nothing), no service worker (the players' worker leaves those paths alone). After its
  `finaleAt` arrival a card offers the full game (`FULL_GAME_URL`) or to keep flying. A new one:
  set `personal`, add its id to `levels/personal.ts` and the loop in `pages.yml`.
- `pwa.ts` + `sw.ts`: installable app. The service worker precaches each build (offline play);
  `vite.config.ts` builds it to `sw.js` with the file list. Updates reload only on the title.
  Files added to `public/` must be listed in `PUBLIC_FILES` there. Icons: `scripts/icons.mjs`.
- `core/Loop.ts`: fixed 60 Hz step + accumulator; render gets `alpha` to interpolate. dt clamped.
- `core/AdaptiveScale.ts`: pure adaptive-resolution logic (windows of slow frames; `Config.adaptive`).
  It scales the composer's targets only: never resize the canvas in flight (it blanks a frame).
- `core/Game.ts`: renderer, scene, flight, camera, sky/water/clouds, adaptive resolution/quality, and the
  current level's `World` (`setLevel` swaps it in place). Modes: `menu` (bot flies the attract backdrop),
  `playing`, `paused`. `onStep`/`onFrame` hooks.
- `levels/`: `World` interface + `LevelDef` (its `load` imports the level's World on demand, so each
  level is its own chunk: never import a `*World` statically outside its folder, Highlands aside); `Highlands` (chunks, scenery, islands), `City`, `Karst`
  (Jade River, with its own palettes), `Fjord` (Aurora Fjords), `Jerusalem` (City of Gold),
  `Canyon` (Red Canyons), `Peaks` (Sea of Clouds), `Atoll` (Coral Atolls), `Ringmoon` (Ringmoon Shallows),
  `Maple` (Maple Valley), `Salt` (Salt Mirror), `Dunes` (Dune Sea), `Coast` (Storm Coast), `Ivy` (Ivy City),
  `Glacier` (Glacier Shelf), `Bayou` (Firefly Bayou), `Orbit` (Quiet Orbit), `Deep` (Whalesong Deep),
  `Paper` (Unpainted Valley), `Quilt` (Patchwork Year), `Hollow` (Hollow Sky),
  `Gates` (Worlds Ajar),
  `Eden` (Tal and Hadar's wedding flight, off the journey track: always open); `index`
  registry.
- `core/Gameplay.ts`: wisps, flow (`Progress`), thermals, lanterns, particles, trails, wind, HUD.
- `core/Changelog.ts`: the players' changelog and the game's version (the top entry; a test keeps
  `package.json` in step) (pure). `Settings` saves the version last seen; `Menu` draws the
  Settings button's dot and the What's new card, marking releases newer than that.
- `core/Analytics.ts`: anonymous play stats to PostHog (EU): a random device id, a queue kept
  while offline, batches by fetch and a beacon as the page goes (pure; `browserAnalytics` wires
  it). `main.ts` sends `app_open`, `flight_start`/`flight_end` (how: rest, title, closed),
  `unlock`, `discovery`, `arrival`, `level_pick`, `bird_pick`, `whats_new`. Only the players'
  build sends: never dev, personal stages, a local server, `navigator.webdriver` or the test flags.
- `core/Lessons.ts`: which trick a flight teaches and its words for the controls in hand (pure;
  `main.ts`'s `teach` shows it, `Settings.taught` saves it).
- `index.html` holds the loading screen (inline, wordless) and says so when the game can't start;
  `main.ts` fades it on the first frame. Link preview tags come from `vite.config.ts`.
- `core/Journey.ts`: lifetime light, the unlock track and the discoveries found (pure; saved by
  `Settings`). See DESIGN's Progression.
- `world/LanternNotes.ts`: the notes a lantern holds and the picker (pure; the recent ones saved
  by `Settings`, so a note waits 30 others before coming back). Eden opts out (`lanternNotes`).
- `world/Discoveries.ts`: every level's hidden finds (names, `LEVEL_FINDS`) and the tracker
  (pure); each level's tests are `world/<level>/finds.ts` (Highlands: `world/highlands/`), handed
  to Gameplay as `World.discoveries`. Finds must stay off the wisps' ribbons (a test flies them).
- `world/Destinations.ts`: a flight's journeys (pure tracker: a beacon over a landmark ahead, the
  wisps lean toward it via `WispPlanner.setGoal`, arrival ends it). A level offers them as
  `World.destinations` (every level: `world/<level>/destinations.ts`, Highlands in
  `levels/Highlands.ts`), built on `world/landmarks.ts` (a pick across open country) or
  `world/walk.ts` (down a river, fjord or canyon); planners lean via `world/goal.ts`. `world/Beacon.ts`
  draws the column of light, `world/Roost.ts` the lit cairn where a stray perches. Arriving adds
  it to the flock: `world/Flock.ts` (instanced birds round the player's, in every level; saved
  in the journey) with the pure slot/spring math in `world/formation.ts`. See DESIGN's Destinations.
- `core/Events.ts`: typed bus (flap, contact, cloud, wisp, lantern, thermal, breach, turn, discovery, destination, arrival, unlock) so audio/fx/ui stay decoupled.
- `player/FlightModel.ts`: pure arcade glide physics; a bird's `FlightTuning` (its
  `Config.species` entry) scales it, neutral for the Tern, and a level's `Air` on top. `Bird.ts` visuals only: one rig built
  from a `BirdShape.ts` and repainted from a `Plumage.ts` palette. `Species.ts`: the birds (shape,
  plumage, tuning). `Bubble.ts`, `LivingLight.ts`: under the sea, the bubble round a bird's head (fitted to any `BirdShape`) and the glowing marks on its feathers. `ChaseCamera.ts` polar springs. `fx/TrailStyle.ts`: wingtip trail colours.
- `world/Rise.ts`: `withRise`, instances that grow out of the ground with the eye's distance, so
  nothing pops at the edge of its reach (hold them a refill's flight past it). With it, for a
  dense forest: `Trees`' `slices` (trees out of view aren't drawn), `ChunkOptions.refresh` (refill
  every so many metres), `CoverStyle.rise`. All opt-in; the bayou uses them.
- `world/Shape.ts`: a small builder of low-poly vertex-coloured shapes (Hollow, Gates).
- `world/`: `noise` -> `Terrain` height field shared by `ChunkManager` (streaming in budgeted stages, LOD,
  generic per-chunk decor with an optional one-chunk-a-frame `prepare`, optional `GroundCover`),
  `instances` (`commitInstances`: end every instanced refill with it, it uploads only what is used), `Trees` (instanced; near, far and optional distant shapes; sun-shadow casters and contact shadows), `Islands`, `Wisps` (+ optional level `WispPlanner`), `Thermals` (columns that launch the bird on the way in; the surge is `FlightModel`'s). `DayCycle`
  palette drives `Sky` (incl. the city's Fuji), `Water`, `Clouds`, lights, post.
  `GroundDetail`: painted terrain detail (patches, strokes, strata, bumps) patched into toon materials.
- `world/highlands/`: `HighlandsLayout` (pure: rotated field grid, farmed fields (decided whole,
  at the centre), the road along every river, buildings and `builtLift` for the flight floor),
  `HighlandsScatter` (pure: forest with glades and birches, rocks, bushes, logs, walls/fences,
  hay, sheep, reeds, boats, flocks per chunk), `HighlandsDecor` (instancing, near/far props,
  casters, contact shadows, chimney smoke), `Land` (ground colour; fields and road painted in the
  terrain shader from `aLand`), `crops` (ground-cover style), `shapes`, `materials`. The rivers and
  farmland are in `Terrain`'s `LandField`.
- `world/city/`: `CityLayout` (pure plan: superblocks -> parts, trees, solid boxes, props; the
  waterfront (bayside road, promenade, river walks) from `shoreDist`/`bankDist`; street furniture,
  power lines (thin solids), rooftop kits and gardens, shop fronts; queries), `CityHarbour` (pure:
  piers, gantry cranes, containers, a ship, moored boats; solids clipped per superblock), `props`
  (records), `traffic` (pure `TrafficPlan`: endless lanes, clipped and sampled per plan, vehicles
  placed per frame into preallocated buffers), `CityTraffic` (car, tram, ferry instancing),
  `collide` (pure look-ahead + wall glance), `BridgeDecks` (bridge and expressway road surfaces in
  the ground material; heights from `deckAt`, the embankments are in the layout), `CityWisps` (avenue/spiral/glide planner, paths
  checked clear), `CityDecor` (instanced buildings, trees in three distances, props, casters,
  contact shadows), `cover` (ground-cover style, `aCityLand`), `shapes` (props, vehicles),
  `geometry` (incl. soft city trees), `materials` (painterly facade, street and prop shaders),
  `CityWorld`.
- `world/karst/`: `KarstLayout` (pure: rivers, terraced paddies, footpaths and bridges, pillars +
  shared radius profile, terrain, queries), `skin` (pure: the rock surface every pillar tier is
  lathed from), `KarstScatter` (pure: trees, villages, pagodas, bridges, boats, boulders, vines,
  buffalo per chunk), `KarstDecor` (instancing, LOD, casters, contact shadows), `Land` (ground
  colour; paddies and paths painted in the terrain shader from `aKarst`), `cover` (ground cover
  with rice), `rock` (limestone shader), `RiverMist`, `KarstWisps` (river/slalom/spiral planner),
  `geometry` (rock, bamboo), `shapes` (props), `KarstWorld`.
  `world/Mist.ts`: shared valley-mist uniforms + `withMist` material patch (also in `Water`).
- `world/fjord/`: `FjordLayout` (pure: fjords, strand/wall/plateau terrain with rounded crags,
  icebergs, lighthouse, snow climate, the terrain's `aLand`; walls are terrain that `solidTop`
  reports for the look-ahead; `ground` includes the villages' roofs), `FjordSites` (pure: fishing
  villages that widen their strand (houses, church, boathouses, jetties, racks; solids that lift
  the flight floor; streets) and waterfalls), `FjordScatter` (pure: forest, village parts, floes,
  boulder beaches, seals, boats, gulls and eagles per chunk), `FjordDecor` (instancing, near/far,
  casters, contact shadows), `rock` (per-pixel cliff relief, ledge snow, beach, streets, spray),
  `cover`, `Waterfalls` (ribbons and spray), `atmosphere` (dawn fog banks, the aurora reflected
  near the shore), `materials` (props with lit windows, bobbing boats, circling birds; water),
  `geometry` (trees, ice, lighthouse), `shapes` (props), `FjordWisps`, `FjordWorld`. The aurora is
  the `aurora` backdrop in `Sky`.
- `world/jerusalem/`: `JerusalemLayout` (pure: designed Old City, valleys and landmarks round the
  origin blending into endless hills, wadis, terraces and towns; per-block parts, trees, roof
  clutter and stalls, and solids (oriented boxes, domed drums); low roofs are canopy; roads,
  paths and dry beds as signed distances (`track`), walled fields on the valley floors),
  `JerusalemScatter` (pure, per chunk: terrace walls by marching squares, field walls, rocks,
  garrigue, oleanders, flocks, swifts, road cypresses), `props` (records), `land` (terrain
  `aJLand` + roads/paths/beds/risers in the shader), `cover` (ground-cover style),
  `JerusalemWisps` (opening ribbon, land-hugging swoops, valley runs, landmark swings),
  `JerusalemDecor` (instanced stone, trees in three distances, props near/far, casters,
  contact shadows; scatters one chunk a frame), `materials` (stone shader with bevels,
  weathering and cool shade; foliage detail; painted dry stone), `shapes` (props), `geometry`,
  `JerusalemWorld`. Hills are the `hills` backdrop.
- `world/canyon/`: `CanyonLayout` (pure: canyons, stepped walls with scree at each cliff's foot,
  dry washes, slickrock, plateau and mesas, arches (half-elliptical bands, the Great Arch ahead
  of the spawn) and hoodoos; walls are terrain that `solidTop` reports, arches report their
  span's underside), `CanyonSites` (pure: ranches and cliff dwellings under a solid brow; pads,
  flight floor), `CanyonScatter` (pure: trees, sites, small props per chunk), `CanyonWisps`
  (canyon runs that thread arches, glides; on a journey, runs down the route to its arch),
  `destinations` (the journeys: down the bird's canyon to an arch), `CanyonDecor` (instancing, near/far, casters,
  contact shadows), `rock` (per-pixel strata, varnish, flutes, the road/wash/slickrock paint from
  `aLand`, bounce light), `cover`, `geometry`, `shapes`, `materials`, `CanyonWorld` (per-chunk
  diagonals, haze). Mesas are the `mesas` backdrop.
- `world/peaks/`: `PeaksLayout` (pure: the cloud sea as terrain (|noise| heaps) with gaps that
  open only in the drawn `surface` (flight keeps `height`), granite spires on one stepped
  `profile` (the collision envelope), the Sky Gate (two spires, a bridge solid with an
  underside, a monastery)), `skin` (pure: each silhouette's joints, sloping partial ledges,
  alcove and chimneys, only ever cutting in; meshes and props read it), `PeaksSites` (pure: rope
  bridges and flag lines between spires, soft and kept off ribbons by `clear`; the monastery
  stair; crane flocks), `PeaksScatter` (pure: pines, ledge and summit cover, alcove huts,
  pavilions, temples, lanterns and windows per spire), `PeaksWisps` (gate ribbon, cloud skims,
  slaloms, tangent swings over summits), `PeaksDecor` (three spire tiers, near/far props,
  casters, contact shadows), `granite` (per-pixel joints round the spire's axis from `aRock`,
  lichen, moss, snow), `cloudSea` (the sea's shader: lobes, heave, gaps, warm glow, lining,
  the marks of a dive into it), `geometry`, `shapes` (props), `materials` (flags, cranes,
  sunbeams), `PeaksWorld`. Snow peaks are the `summits` backdrop; the mist rests on the cloud
  tops via `uMistBase`. Open cloud is soft (`softness`, `World.softGround`): a descent glides in for
  a breath and out (`FlightEnv.softAt`), the bird melting into it (`Bird`'s veil).
- `world/atoll/`: `AtollLayout` (pure: atolls on a coarse grid, each a wobbly reef ring with
  motus and passes round a lagoon, a crest that dries in patches, sand bars, seagrass; mushroom
  rocks lathed from one notched profile; high islands (the home one's fang ahead of the spawn)
  that `solidTop` reports as solid; bungalow piers and fishing villages of stilt huts on a sandy
  shelf as soft canopy (`roofAt`)), `AtollScatter` (pure, per chunk: trees, the villages' huts,
  walkways and fires; canoes, nets, coral heads, fish, turtles, rays and seabirds, moving things
  on circles checked clear), `AtollWisps` (skipping-stone hops aimed at the next atoll, reef
  rims, rock slaloms, island swings), `AtollDecor` (instancing, near/far/distant trees, casters,
  contact shadows, smoke), `land` (the ground's paint from `aAtoll`: jungle crowns, wet sand and
  swash foam, tide pools, ripples, seagrass, coral gardens), `cover` (ground-cover style),
  `materials` (the life's vertex-shader motion, smoke), `shapes` (props), `Surf` (an animated
  foam strip per atoll in view), `geometry`, `AtollWorld`. Cumulus are the `cumulus` backdrop; the level's `waterClarity` lets
  the seabed's colours through the water. Deep water is soft (`softness`, `World.softGround`): a
  descent glides under it for a breath, the bird tinted but in sight.
- `world/ringmoon/`: `RingmoonLayout` (pure: a shallow sea with terraced moss islets, sand bars
  and mainland of rolling hills, leaning basalt spires lathed from one knuckled profile (the lean
  is a shear in the instance matrix; queries follow the leaning axis), the ship (an ellipsoid
  hull with an underside, four leg capsules), the two gate spires beside it, alien props on the
  land: landers and crystals (soft, under the canopy) and beacon towers (solid; rings spun in
  the shader); the explorers' outposts by the landers and the camp on its spit by the ship (habs,
  masts, lit paths; soft, `pathDist`), floaters on high circles (`floaterNear`: the planner's
  `clear` keeps ribbons off them) and the life circles (`LIFE_PATHS`)), `RingmoonScatter` (pure:
  fronds, outpost parts, glow bulbs, terrace steps, fish, grazers per chunk; moving things on
  checked circles), `RingmoonWisps` (the run under the ship, grove slaloms, skims, swings round
  tall spires), `RingmoonDecor` (instancing, near/far, casters, contact shadows), `land` (the
  ground's paint from `aRing`: moss cushions, basalt risers, shore foam, tide pools, seabed,
  paths), `rock` (per-pixel column faces and cracks on the spires and steps), `cover`,
  `materials` (the giant's and second sun's fills, `aGlow` night glow, the life's vertex
  motion), `shapes` (explorers, life, cover shapes), `geometry`, `RingmoonWorld`. The ringed
  giant and the second sun are the `giant` backdrop in `Sky`.
- `world/maple/`: `MapleLayout` (pure: rivers on a noise's zero contour, valley floors with
  farmland, rounded wooded mountains; the home lake on the river ahead of the spawn with its
  gate in the water (posts and beams solid, an underside the look-ahead eases under), the
  pavilion's island and the home temple; temples on levelled pads (pagoda solid, hall a soft
  roof); tunnels of gates climbing at a fixed grade on benches cut into the slopes, soft, kept
  from generic ribbons by `inGates`, with an open lead-in and a shrine; drum bridges; towns (a
  straight street of townhouses on a levelled strip along a river, one on the home lake's
  shore; the street open, the roofs soft; `townAt`/`townStrip`); the land's forest, cedar share
  and autumn "turn" in `land()`), `MapleScatter` (pure: the forest in five
  tree types, temples, gates, farmhouses, stone lanterns, the lake's floating lanterns, town
  houses, the hamlets' storehouses, persimmons and rice racks; herons, deer, farmers lazily), `MapleWisps` (the opening through the gate, river runs, tunnel climbs
  with an approach glide, pagoda swings, runs down a town's street, valley-seeking glides planned backward from a look
  ahead), `destinations` (temples, and the tunnels' feet), `MapleDecor` (instancing; trees cast
  from their distant shapes; the floating lanterns drift per frame), `land` (ground colour and
  `aMaple`: roads, flagstones, gravel, canopy mottle, fallen leaves), `cover` (pampas, spider
  lilies), `Leaves` (falling leaves round the camera, in the shader), `Geese` (V lines high
  overhead) and `Dragonflies` (low over the ground near the bird), both wrapping round the
  camera, `materials` (crows and poled boats moved in the vertex shader; smoke), `geometry` (trees),
  `shapes` (buildings, gates, bridge, lanterns, life), `MapleWorld`. The ranges on the horizon
  are the `maples` backdrop in `Sky`; the harp is `Music`'s `harp` voice.
- `world/salt/`: `SaltLayout` (pure: the flats a film under the water with patches of dry
  crust (`dryness`), the opening run kept flooded; islands of fossil-coral rock on a grid, each
  a wobbling dome ringed by dry salt (`islandAt` leaves `iIsland`/`iS`; `onIsland`), the home
  one straight ahead; red lagoons on an offset grid (`lagoonAt` leaves `lLagoon`/`lS`); salt
  works (rows of heaps); the lodge on the home island's salt and the old train on open crust;
  soft ground over cacti, heaps, roof and train), `SaltScatter` (pure, per chunk: cacti as
  `Trees` records, boulders, heaps, the sites; tussocks and flamingos lazily), `SaltDecor`
  (instancing, glowing windows), `Lagoons` (each lagoon's red water disc, and flamingo skeins
  circling it, flown in the vertex shader), `land` (colour, `aSalt`, the crust's hexagons per
  pixel), `materials` (flags, skeins, the lagoons' water), `shapes`, `SaltWisps`, `finds`,
  `destinations`, `SaltWorld`. The mirror is `fx/Mirror.ts`: a level's `mirror` > 0 renders
  `MIRROR_LAYER` (opt in with `reflectInMirror`; the lights are on it) from the eye reflected in
  the water at `render.mirror` resolution, which the water samples (`mirrorUniforms`). The
  volcanoes are the `volcanoes` backdrop; the panpipes are `Music`'s `panpipe` voice.
- `world/dunes/`: `DuneLayout` (pure: great ridges along z every `ridgeSpacing`, each a gentle
  windward flank and a steep slip face that swap sides along it, a sinuous crest rounded over
  3 m; transverse dunes across the flanks; star dunes (pinwheel arms; the Mother Dune behind the
  home oasis); oases snapped to a corridor's middle (pool under the water, palm ring, village
  wedge (`inVillage`), the home tower); buried cities on a swept floor; caravan routes down the
  corridors round the pools; `hDune`/`rSlip` scratch for the paint; soft ground over palms,
  roofs and columns), `DuneScatter` (pure: palms, villages, tents, campfires (`campfire`), ruins,
  acacias, rocks; dry grass and fennecs lazily), `DuneDecor` (instancing, glowing windows,
  flickering fires), `Caravans` (camels placed per frame along their routes, casting shadows;
  lanterns), `life` (pure: balloons drifting round their spots, gazelle herds on loops, by
  time), `Balloons` (per frame; glow from inside after dark; the only thing the bird glances
  off, `collide`), `Wildlife` (gazelles pronking; a falcon flying alongside, from `World.bird`),
  `materials` (the camels' pace in the vertex shader), `land` (colour, `aDune`, wind ripples,
  slip streaks, pebbles; quads split along crests), `shapes`, `DuneWisps` (draped ribbons
  planned back to front, crest runs, star-dune and balloon swings, oasis crossings), `finds`, `destinations` (only landmarks the bird can reach without a mountain of
  sand between), `DuneWorld`. The far ridges and the Milky Way are the `dunes` backdrop in `Sky`; the fiddle is
  `Music`'s `imzad` voice, the drum its `tende` beat.
- `world/coast/`: after the Cliffs of Moher. `CoastLayout` (pure: land and sea split on a noise's
  zero contour, tilted into one endless coast (`coast`, the signed distance; a small noise near
  the shore bites bays and buttresses), cliffs 60-175 m (`cliffH`) as terrain that `solidTop`
  reports, their face ribbed (`rib`), a plateau of walled
  fields inland (its rise capped by the noise value: the distance leaps where the gradient
  vanishes); a few stacks only under the high walls, each within `STACK_STRAY` of its cell,
  slabs (`sq`, collisions in their own stretched plan) of tiers within `stackProfile`; the Old Man ahead of the spawn with the opening
  lane through the sound inside it, the tower (`tower`) on the cliff top, lighthouses on
  headlands, harbour villages where the cliffs come down to a beach; `standingTop` for what stands
  up, which the wisps' `clear` uses), `CoastScatter` (pure, per chunk: houses, chapels, piers,
  boats, walls (off steep ground), sheep, gorse, rocks, gannets, the tower and the flagstone fence
  by it, glows, and the shoreline traced by marching squares for the surf, stacks' waterlines
  included), `CoastDecor` (instancing, near/far stacks, casters, contact shadows), `Surf` (foam
  rows on the swell's beat, refilled from the chunks' shoreline), `Crashes` (white water climbing
  a wall when a crest meets it: a sheet per shore segment, joined at shared ends, aged per pixel
  from the swell; `SURF_STRIDE` carries each segment's face lean), `weather` (pure: squalls
  drifting with the wind, rain, strikes, gusts), `Storm` (squall clouds, slanted rain
  cylinders, streaks round the eye, bolts, thunder's delay; writes `World.weather`), `land` (ground colour,
  `aCoast` and `aSea`: the cliffs lit with a smooth seaward normal turned by the ribs),
  `materials` (the shared weathered-sandstone paint for cliffs and stacks; the beams'
  soft-edged shader), `cover`,
  `shapes`, `CoastWisps` (cliff runs in one sense round the coast within a glide's climb, stack
  slaloms and swings, the opening along the wall, a run along the route through a beacon;
  seaward rather than generic near the wall), `finds`, `destinations` (a sea lane inside the
  stacks on `walkDestinations`), `CoastWorld` (a finer terrain lattice via `ChunkOptions.res`;
  beams per frame; updrafts off the high cliffs via `thermalOk`). The rough sea is `Water`'s
  `rough` (`LevelDef.rough`) heaving on `world/swell.ts` (shared uniforms + GLSL + TS: the
  water's ring mesh, the surf and the crashes keep one beat); the gusts are in `assist`; the
  weather's flash and gloom are applied by `Game`, its thunder, rain and wind by `GameAudio`
  (`Sfx.thunder`/`weather`); the far squalls, headlands and rainbow are the `storm`
  backdrop in `Sky`; racing cloud shadows are `levelLight`'s `cover`/`drift`. The tin whistle is
  `Music`'s `whistle` voice, the bodhrán its `bodhran` beat.
- `world/ivy/`: `IvyLayout` (pure: a straight grid of avenues along z and streets along x
  over rolling land; districts (downtown towers, midtown, low, wild woods) and flooded ones
  whose streets are canals (`wetness`, the opening avenue always wet); blocks (`block(i, j)`,
  cached) split into buildings (towers with broken crowns and walls, roof gardens, an ivy share
  and facade style) or parks with ponds; highways down some avenues (decks on columns, spans
  fallen); the home: the Crown Tower on an island in its pool ahead of the spawn, its great
  tree (`crown`), and the old Ferris wheel (`wheel`); `solidTop`/`pushPoint` on the city's
  contract (buildings, decks, columns, tower, tree, wheel), `skyline`, `roofAt`, `clear`,
  `towerNear`), `IvyScatter` (pure, per chunk: building boxes (`BOX_STRIDE`), woods, street
  trees, highways; cars, buses, lamps, rubble, tanks, ivy curtains, lily pads and deer lazily),
  `IvyDecor` (one instanced box mesh for every building in the facade material, trees with
  distant shapes that also cast, props near/far, casters, contact shadows), `materials` (the
  facade painted per pixel from `aBox`: windows, streaks, ivy, moss), `land` (the streets,
  kerbs, crossings, cracks and puddles painted from `uIvyGrid`; `aIvy`), `Motes` (seeds by day,
  fireflies by night round the camera; a swarm over the pool), `IvyWisps` (the opening down the
  flooded avenue and round the Crown Tower, street and canal runs with quarter turns at the
  crossings, swings round towers, glides over the roofs; generic patterns only over open
  ground), `finds`, `destinations` (tall towers, park ponds), `shapes`, `IvyWorld` (morning mist
  in the streets). The far towers are the `skyline` backdrop in `Sky`; the felt piano is
  `Music`'s `piano` voice.
- `world/glacier/`: `GlacierLayout` (pure: rifts on a noise's zero contour (`rift`, signed
  distance to the water, `heading`/`toCentre` along and onto the centre line, each step capped)
  and the open sea beyond a calving front (`sea`), `bank` the smaller of the two; the shelf
  44 m up with a sheer face, nunataks, crevasse fields; ice arches over straight reaches (the
  Blue Gate ahead of the spawn; canyon arch shape, `archFrame`/`archTop`/`inArch`), bergs at sea
  (table, spire, dome on one radius profile), stations (huts on stilts, mast, radome; the home
  one beside the opening rift), emperor colonies, whales on circles (`whalePose`); `solidTop`/
  `pushPoint` on the city's contract (arches with an underside, bergs, masts, cliffs as terrain),
  `clear`), `GlacierScatter` (pure: station parts, floes; huddles, seals on floes and petrels
  lazily), `GlacierDecor` (instancing; arches, four berg meshes, props near/far on Fjord's prop
  material, casters, contact shadows), `land` (`aGlacier`/`aFace`: the cliffs painted as blue
  ice from a face normal, notch, flutes, strata; sastrugi, crevasses, glints), `materials` (the
  ice shader: strata, glow through thin ice, glints; whales, blows), `geometry` (arches, bergs,
  whale), `shapes`, `Dust` (diamond dust round the camera), `Whales`, `GlacierWisps` (the
  opening down the rift through the gate, rift runs threading arches, drop-ins from the shelf,
  wheels round, berg swings and front runs at sea; on a journey along the route itself; `trend`
  for the journeys' direction), `finds`, `destinations` (down the rift on `walkDestinations`),
  `GlacierWorld`. `GlacierSites` (pure, `layout.sites`): seracs (soft, via `built`), sled tracks
  to camps and between stations (painted from `aFace.z`, flagged), ships (an icebreaker below
  stations, wrecks frozen into rifts; solids in `solidTop`/`pushPoint`/`clear`), the meltwater
  falls (`fallPath` for the fjords' shared `Waterfalls`), penguin bands and sliders
  (`penguinPose`), orca pods (`orcaPose`) and `calveSpot`; the meltwater itself is the layout's
  `melt` (`aGlacier.w`). `Calving` (a slab toppling into the sea, spray, `World.rumble` for
  `Sfx.calve`), `Life` (moving penguins, petrels alongside, from `World.bird`). The far range,
  far bergs, halo and sundogs are the `ice` backdrop in `Sky`; the glass harmonica is
  `Music`'s `crystal` voice.
- `world/bayou/`: `BayouLayout` (pure: the water as one signed distance (`water`, scratch
  `wChan`/`cFam` for the channel last asked about): two families of channels on noises' zero
  contours, lakes on a third noise, the home channel (`homeX`, `homeHalf`, meandering from the
  spawn) and Moon Lake laid on top and kept clear of the rest; land as hammock forest and open
  marsh (`forest`, `marsh`), the canopy rising from a mangrove fringe at the bank; cypresses in
  the water per `cypressCell` (groves, lone ones; `crown`), the Old Cypress on its islet
  (`giant`), stilt cabins on the banks and sunk paddle steamers in the lakes, cached per cell;
  all soft: `flightGround` is the canopy, crowns, roofs and decks, `skyline` the highest of it
  round a point), `BayouScatter` (pure, per chunk: the forest by distance to the water
  (cypress, live oak, mangrove, palm), the cypresses standing in the water, cabin sites with
  docks, lanterns and pirogues, steamers; reeds, lilies, wading birds, gators, logs and knees
  lazily), `trees` (one crown plan per kind, drawn at three details so the silhouette holds),
  `leaves` (leaf dabs painted on the near crowns), `BayouDecor` (instancing, sliced trees that
  rise at the forest's edge, lit panes and lantern globes that
  glow after dark), `land` (ground colour; `aBayou` for the cover), `cover` (cattails,
  sawgrass, saw palmetto), `shapes`, `BayouWisps` (the opening down the home channel and round
  the Old Cypress, channel runs, grove skims, dives, cypress swings; the run in curves onto
  the beacon and homes in on it), `finds`, `destinations` (cabins, steamers), `BayouWorld`
  (mist on the water at night and dawn; fireflies are Ivy's `Motes` with a fireflies getter,
  and a swarm round the Old Cypress). The moon and the far tree line are the `bayou` backdrop
  in `Sky`; the clarinet is `Music`'s `clarinet` voice.
- `world/orbit/`: high over the Earth; no terrain, shared sky, water or clouds (`LevelDef.space`)
  and near-black shadows (`shadowTint`). `OrbitLayout` (pure: at most one body per grid cell:
  garden rings, small moons, greenhouses, satellites, the far probe; the ice river along a
  noise's zero contour with a clear lane (`lane`, `laneY`); every solid is one signed distance
  (`dist`, `iceDist`, `solid`), with `normal`/`push` off its gradient), `collide` (pure:
  look-ahead and glance on that distance, up and down as well as sideways), `gravity` (pure:
  `Orbiter`, a moon catches a passing bird into orbit by steering through its input, the stick
  tips and tightens it, away lets go with a fling; `orbitRadius` is shared by the ribbons, the
  beacons and the ice's clearing; `World.sling` tells Gameplay, `World.gaze` turns the
  `ChaseCamera` toward the moon),
  `OrbitWisps` (through rings, swings round moons, the ice lane, plunges to the deck,
  corkscrews; planner options in `Wisps`: `loops`, `reanchorHeight`, `expireBeyond`, `magnet`),
  `noiseTile` (pure: the one texture), `Planet` (Earth, its edge and space in one shader; the
  drawn sun sets under the Earth's edge while the light turns to the moon's, `sunSink`),
  `Airglow` (the soft deck, `Config.orbit.deck`, and the aurora curtains on it), `shapes`,
  `OrbitDecor` (instanced per kind, refilled every 60 m, grown in by `Rise`; rings turn per
  frame), `finds`, `destinations`, `OrbitWorld`. Its flight is `World.air` (`Air` in
  `FlightModel`: speeds added to the bird's, the rest multiplied, `stroke` the Deep's swimming
  wingbeat; neutral elsewhere);
  `softSparks` and `hush` are its other `World` hooks. Dust is the Glacier's. The electric
  piano is `Music`'s `rhodes` voice.
- `world/deep/`: under the sea (`LevelDef.space` too: the shared water is off, and the sky and
  clouds are drawn only while `World.sea.eyeOut`). `DeepLayout` (pure: reef, terrace and abyss on
  one noise joined by steep walls, the opening lane kept clear; at most one landmark per grid cell
  by `ON_REEF`/`ON_TERRACE`/`IN_DEEP` (arch, spire, house, wreck, temple, bones), the home arch and
  house placed by hand; whale pods on circles (`whalePose`), jellyfish; every solid is one signed
  distance (`solid`, `siteDist`) for Orbit's `collide`; `height`, `kelp`, `garden`),
  `currents` (pure: `Currents`, streams along the walls and through the arches, checked clear;
  `Drift`, riding one by steering through the input, stick against it to leave; `buoy`), `Streams`
  (draws them), `breach` (pure: `Breach`, the leap out through the surface as an arc steered through the input),
  `sea` (the light: depth, veil, caustics, the birds' own shine as shared uniforms and GLSL, `withSea`
  patches a material; also `World.sea`'s fog and sun), `Waters` (the surface from both sides with
  ripples, the open water behind everything, sunbeams, plankton, bubbles), `DeepScatter` (pure, per
  chunk: corals, kelp, fish schools, mantas and turtles; its cells must divide the chunk size),
  `DeepDecor` (`Kind`: one instanced shape; corals twice, big ones seen from farther and small ones
  in lighter shapes, with contact shadows only; jellies that `spring`), `materials` (sway, swim,
  fish parting round the bird, jellies, landmarks washed by their own lamps), `shapes`, `land`,
  `DeepWisps` (arch and nave runs, rides down a current, swings, plunges, leaps on the bird's own arc, the run in to a
  beacon), `finds`, `destinations`, `DeepWorld`. The birds' bubbles and glow are `player/Bubble.ts`
  and `player/LivingLight.ts` (`LevelDef.undersea`, `Bird.setUndersea`/`undersea`, `Flock.undersea`); the whales' song is `World.song` and
  `Sfx.whale`; the tongue drum is `Music`'s `tongue` voice.
- `world/paper/`: a white folded-paper land the bird paints (`LevelDef.space`: its own sky, water and
  clouds; `pale`: HUD words get a dark edge). `PaintMap` (pure: pigment and amount per 8 m cell,
  a wrapping window round the bird; `brush`, `spread` for a blot or flood run out over time),
  `pigments` (six palettes), `PaperLayout` (pure: a jittered lattice of flat facets, lakes, one
  flower per cell, villages, groves; no solids), `Flowers` (pure: asleep, opening, burst), `bursts` (pure: the mark each kind of flower
  leaves; `KIND` indexes `PIGMENTS`),
  `cranes` (pure poses), `PaperScatter` (pure, per 207 m piece), `paint` (`withPaint`: every
  material reads the map at its instance's root, for its colour and how far it has unfolded;
  vertex colours are roles, not colours: brightness, place in the palette, share left white),
  `shapes`, `Land` (its roles from the pure `roles`), `PaperDecor`, `Blossoms`, `Streamers` (the
  updrafts, `World.updraft`), `Picture` (the flight from above for the Rest card, `World.picture`;
  placed by the pure `framing`), `CraneFlock`, `Drops`, `PaperSky`, `PaperWater`,
  `PaperWisps` (flower to flower), `finds`, `destinations` (flowers still asleep), `PaperWorld`
  (flaps, rolls, dives and wisps (`World.wisp`) paint; `World.bloom` sounds a burst, `bloomKind` picks its notes; a new flight
  lays out a fresh sheet). The music box is `Music`'s `musicbox` voice.
- `world/quilt/`: a quilted felt and wool country where heading is the time of year (`LevelDef.space`:
  its own sky, water and clouds; `pale`; `beams`: fainter lantern columns on the white). `year`
  (pure, and the same sums as GLSL: `yearOf` a heading, `yearAt` a place seen from the eye; 0
  spring, right is later), `palette` (each season's colours, air and light), `wool` (`withWool`:
  every material takes its season at its instance's root, or per ball; quilting, prints, stitches,
  gold thread, fuzz), `QuiltLayout` (pure: patches (`patch`: id, kind, distance to the seam, the
  same warp in the land's shader), hills, the home lake, villages, one spool per cell, `CAT`; no
  solids), `Winder` (pure: the thread's catch, the lap steered through the input, months, the
  burst and toss, slipping and winding back; `ground` lifts over finished trees), `Spools`
  (spools, wool, month pegs, thread, crowns; only wound ones draw the costly parts),
  `QuiltScatter` (pure, per chunk), `QuiltDecor`, `shapes`, `QuiltSky` (dyed cloth, sewn clouds,
  cross-stitch stars, lights over winter), `QuiltWater`, `Flurry` (petals, down, leaves, snow by the
  bird's season), `updraft`, `QuiltWisps` (spool to spool, always round to the right, clear of
  bare ones otherwise), `finds`, `destinations` (bare spools; the beacon stands on the circle),
  `QuiltWorld` (`World.season` picks the music's key, `World.month` sounds each peg, `gaze` turns
  the camera to the spool). The hammered dulcimer is `Music`'s `dulcimer` voice; `MusicStyle.seasons`
  lets the mode follow the season.
- `world/hollow/`: a valley rolled into a tube (`LevelDef.space`), 1600 m round. All logic is on a
  flat sheet (x round the valley with that period, y up, z along); only drawing rolls it: `bend`
  (`withRoll` patches the end of any vertex shader; `rollAll(object)`; identity near the eye;
  `userData.unrolled` opts out; a fragment shader naming `vRolled` gets the bent place from the
  eye). `roll` (pure, the same sums: `bend`, `nearest`; `Roll`: the sheet's lowest line follows the
  bird, holds still in the middle, and `hand`s the bird to the far side's ground; `RollTurn` is the
  `World.turn` everything in flight is moved by (`Wisps`, `Particles`, `Trails`, `Flock` `.turn`,
  `Game.turnOver`, whose `hang` spring brings bird and eye round together); `LightAir`: lighter the
  higher), `HollowLayout` (pure, seamless round the valley via `ringNoise`: two long rivers, others
  right round (`hoopZ`), `bank`, woods, fields, villages, pearls; no solids), `Pearls` (pure:
  bursts, and the flowers each leaves), `HollowScatter` (pure, per 200 m piece), `paint` (the land's
  shader, `propMaterial`, the haze both share with the dome), `Land` (pieces worked on a row at a
  time within `buildMs`, three LODs, skirts), `River`, `HollowDecor`, `shapes`, `Middle` (pearls,
  rain, rainbow rings, the thread; plain space), `HollowSky` (the valley's ends, the sun as a bead
  on the axis), `HollowWisps` (rivers, rounds, and ways over through a pearl, laid whole), `finds`,
  `destinations` (villages, mostly overhead), `HollowWorld` (`World.haze`, `shine`, `beamTop`, `wrap`,
  `drawnAt`). The kalimba is `Music`'s `kalimba` voice; `MusicStyle.mirror` answers each note turned
  over. Headless tests must set `Config.flight.maxAltitude` from the level, as `Game` does.
- `world/gates/`: four worlds over the same hills (`LevelDef.space`), and stone rings open between
  them: front to back leads to the next world, back to front to the last. `realms` (pure: `crossing`
  of a line with a ring, `worldsOf` a ball as a bitmask, `land`: each world's height from the one
  terrain; 0 Green, 1 Tide, 2 Glow, 3 Frost), `air` (shared uniforms and the same sums as GLSL:
  `worldAt` counts the rings between eye and pixel, `LIFT` moves the ground per world, `AIR` the
  haze; `Airs`, each world's light by the hour; at most `OPEN` rings at once, nearest the eye). Every
  material draws one world and discards the pixels of the rest; there is no second render.
  `GatesLayout` (pure: hills, rings (home row, rows of three, flat ones, the Great Ring), villages,
  groves), `Ways` (pure: the bird's world; eases it off a ring's stone and keeps the eye on the bird's
  side of it), `palettes` (`SKIES`, a later hour in each), `paint` (`landMaterial`, props), `shapes`,
  `GatesScatter` (pure, per chunk), `GatesDecor` (`Spots`: a thing at a place, one shape per world;
  whole in the eye's world, and only what shows through a ring in others), `frame`, `Films` (the
  light inside a ring's edge), `Weavers` (ribbon fish looping through rings), `GatesSky`, `Seas`,
  `Motes`, `GatesWisps` (ring to ring; never a flat one nor the same one twice), `finds`,
  `destinations` (rings), `GatesWorld` (`World.eye` tells it where the camera is before it draws;
  the chunks' materials follow the worlds in view; `ambience: 'worlds'`). The music is
  `MusicStyle.voices`: an instrument per key, the key following the world (`seasons`).
- `world/eden/`: Tal and Hadar's wedding flight. `EdenWorld` wraps a `HighlandsWorld` built on
  `EdenLayout`'s reshaped land (pure: three sites searched for level dry ground, each a meadow
  blended into the hills; the venue's parts in its own u/v frame (`VENUE`), the wave roof's
  height, soft lifts over its trees, the pictures as slabs `pushFrame` glances off), `journeys`
  (pure: Tal's picture, Hadar's, then the venue with no cairn; then the isles), `EdenWisps`
  (straight ribbon through each stop's light on the run in), `EdenScenery` (easels, venue,
  heart rose beds, sky lanterns in a shader; `SkyWords`: "Tal ♥ Hadar" in lantern light), `countryside` (pure, per 300 m cell: road arches
  and lights, heart groves, heart clouds, doves) drawn by `EdenCountry` (also the petals),
  `cover` (lavender and rose fields), `heart` (the shape; the lake in `EdenLayout`), `finds`, `photos` (the pictures, kept veiled as `photos/p0-2.bin`
  by `veil.ts`; make new ones with `node scripts/eden-photos.mjs`; `ui/PhotoCard` shows them on
  arrival). A destination may have no `roost` and its
  own `message`; `World.arrived` and `LevelDef.wispColor` are the level's hooks.
- Shared lighting (see DESIGN's Rendering): `fx/SunShadows` (shadow map round the bird, high),
  `world/ShadowCasters` (near-only caster proxies on layer 1), `world/ContactShadows` (blobs under
  trees/props), `world/CloudShadow` (drifting cloud shadows patch), `world/LitScenery` (gives every
  lit mesh of a level shadows and cloud shadows), `fx/shaders/shafts` (light shafts),
  `world/GroundCover` (grass and flowers on the chunk lattice; a level opts in with a `CoverStyle`).
  Strengths per level in `Config.levelLight`.
- `fx/`: `Composer` (render -> light shafts -> bloom -> painterly -> output), `Particles` (ring-buffer pools), `Trails`,
  `Wind` (speed streaks), `BlobShadow`.
- `audio/`: `AudioEngine` (context, buses, synthesized reverb), `Music` (lookahead scheduler, layers),
  `Sfx`, `scales` (pure theory + `StepScheduler`), `GameAudio` (event wiring).
- `ui/`: `Hud`, `Menu`, `TouchControls`, `styles.css`. `Fullscreen` (API/iPhone/standalone detection,
  platform), `FullscreenPrompt` (the launch card: Go fullscreen + install guide per platform, the
  browser's own Install button via `pwa.ts`'s held `beforeinstallprompt`; skipped when standalone,
  fullscreen, dismissed for good, `?autopilot` or `navigator.webdriver`).
