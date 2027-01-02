/**
 * Every tunable lives here. Values are plain mutable numbers so the ?debug panel can edit them
 * live; systems read them each frame instead of caching. Units: metres, seconds, radians.
 */
export const Config = {
  flight: {
    cruiseSpeed: 26, // speed the bird relaxes to in level flight
    minSpeed: 15, // soft floor: below this the nose is gently pushed down, never a stall
    maxSpeed: 68, // soft ceiling: extra drag above it
    speedRelax: 0.35, // 1/s, how quickly speed returns to cruise from below
    speedRelaxFast: 0.18, // 1/s, slower bleed above cruise so dive speed carries into the pull-up
    gravityAlongPath: 14, // m/s^2 traded between speed and pitch (dive = faster, climb = slower)
    diveGravity: 1.35, // multiplier on gravityAlongPath when nose-down: dives build speed faster
    maxClimb: 0.6, // rad, ~34 deg nose-up at full input
    maxDive: 0.85, // rad, ~49 deg nose-down at full input
    pitchOmega: 3.2, // critically damped spring frequency for pitch response
    maxTurnRate: 1.15, // rad/s yaw rate at full input
    turnOmega: 3.6, // spring frequency for turn-rate response
    bankPerTurn: 0.75, // rad of bank per rad/s of yaw rate
    maxBank: 1.0, // rad
    bankOmega: 5, // spring frequency for visual bank
    flapLift: 7.5, // m/s of upward velocity added per flap
    flapBoost: 4, // m/s of forward speed added per flap
    // m/s above which flaps add no more speed (scaled by the bird's speed): boosting is a burst
    // out of cruise, and diving stays the way to go really fast (nonstop flaps used to reach ~67)
    flapSpeedCap: 45,
    flapCooldown: 0.45, // s between flaps while held
    flapBuffer: 0.25, // s before the cooldown ends within which a press is kept and flaps on time
    liftDecay: 1.6, // 1/s, how quickly the extra vertical velocity fades
    climbBeatPitch: 0.12, // rad nose-up (while steering up) above which the bird beats its wings
    climbBeatInterval: 0.4, // s between climb wingbeats
    climbBeatLift: 1.7, // m/s of upward velocity per climb wingbeat (at the steepest climb)
    climbBeatBoost: 0.8, // m/s of forward speed per climb wingbeat
    minAltitude: 6, // m above water level the bird is gently pushed back up from
    // m above water level where a soft ceiling starts. Overwritten by the level's ceiling on a
    // level switch (LevelDef.maxAltitude); exposed here for live tuning.
    maxAltitude: 400,
    boundsPush: 0.06, // strength of the soft altitude push (per metre of overshoot)
    clearance: 1.6, // m the bird's body keeps above the water, and the margin for solid scenery
    groundHeight: 4, // m the bird never goes below over land (treetops, roofs and cloud sea too)
    groundCushion: 6, // m above that floor over which the nose is eased level, so it glides in
    groundLead: 0.7, // s of current sink rate the cushion looks ahead, so fast dives ease out early
    // Soft cloud (a level's softAt, the Sea of Clouds): a dive sinks in and is buoyed back out.
    cloudSkim: 2.5, // m over the cloud tops the bird rests (it brushes them; the land floor is groundHeight)
    cloudDepth: 6, // m under the cloud top the bird glides down to (its cushion's floor in the cloud)
    cloudHold: 2.5, // s the cloud lets the bird stay under before it eases it back up
    cloudRecover: 1, // how fast that breath comes back out of the cloud (s per s)
    cloudDip: 14, // m under the cloud top the bird can sink at most (a backstop; the cushion turns it first)
    cloudDrag: 1.2, // 1/s, how fast the cloud soaks up the bird's sinking and any extra lift
    cloudPitch: 0.08, // rad of nose-up per metre under the cushion's floor, so the bird rises out
    cloudClimb: 0.22, // rad, the steepest the cloud lifts the nose (a gentle climb out, no leap)
    cloudLead: 0.5, // s of the current climb the cloud's lift looks ahead, so the bird arrives at the tops level
    cloudVeil: 2.4, // m over the cloud top through which the bird's lower parts fade into the cloud's colour
    cloudFade: 1.5, // m either side of the cloud top over which the whole bird melts into the mist
    waterTint: 0.45, // how much of the water's colour the bird takes under the surface (deep water)
    waterDeepTint: 0.75, // how much the whole bird takes at the dive's full depth
    cloudIn: 0.6, // m under the top at which the bird counts as plunged in (it is out again at the top)
    cloudMuffle: 4, // m under the cloud top at which the whole mix is fully muffled
    cloudCutoff: 600, // Hz, the muffle's lowpass at its deepest
    shoreBlend: 3, // m of terrain above the water over which the water margin blends into the land floor
    terrainLookahead: 1.4, // s ahead to sample the ground for the climb assist
    terrainAssist: 1.6, // how strongly the nose lifts to clear terrain ahead
    bounce: 0.55, // fraction of downward speed returned as upward speed on contact
    skimSlowdown: 0.18, // fraction of speed lost per second while skimming
    skimHeight: 5, // m above the water within which a skimming bird (species.waterSkim) gains speed
  },
  tricks: {
    cooldown: 0.25, // s after a trick before the next can start
    rollRate: 13, // rad/s peak spin of a barrel roll (~0.7 s per turn with the ease in and out)
    rollAccel: 70, // rad/s^2 spin-up and braking
    rollHop: 5, // m sideways per turn, toward the roll
    maxRolls: 3, // turns a held roll can reach
    divePitch: 1.2, // rad nose-down in a dive-bomb (~70 deg)
    diveMin: 0.6, // s, shortest stoop (a quick double tap)
    diveScalePerSec: 0.4, // score multiplier gained per second of stoop past diveMin (uncapped while held)
    diveBoost: 5, // m/s added as the wings tuck
    diveGravity: 1.8, // extra pull on top of the usual dive gravity
    diveExtraSpeed: 14, // m/s the dive-bomb may run past maxSpeed
    diveMinHeight: 30, // m above the surface needed to start one
    divePullTime: 0.9, // s of fall left when the pull-out starts, whatever the hold
    pullTime: 0.7, // s of firm pull-out after the stoop
    pullPitch: 0.35, // rad nose-up at the start of the pull-out
  },
  camera: {
    distance: 6.2,
    height: 1.5,
    lookAhead: 6,
    posOmega: 5.5, // spring frequency for camera position
    baseFov: 62,
    fovPerSpeed: 0.55, // extra degrees of FOV per m/s above cruise
    maxFov: 90,
    rollFollow: 0.35, // fraction of the bird's bank the camera adopts
    pitchFollow: 0.4, // fraction of the bird's pitch used to place the camera
    gazeYaw: 0.5, // rad the camera turns toward what the bird circles (a small moon) ...
    gazeNarrow: 0.22, // ... and more on a narrow screen (times how narrow)
    gazeOver: 0.75, // rad more there for each 1 of gaze past 1 (a spool being wound)
    gazeBack: 0.5, // share it backs off as well
    gazeOmega: 1.8, // spring frequency of that turn
    cloudAim: 0, // m over the cloud top the camera aims while the bird is in the cloud
    waterAim: 3.5, // m under the water the camera may aim to follow the bird (clear water shows it)
    cloudSoft: 2, // m over which the camera eases onto its floor over a soft surface instead of stopping dead
    cloudClear: 2, // m the camera keeps over the heaps of cloud under and ahead of it
    cloudOmega: 3, // spring frequency of that floor as it follows the cloud's heaps (higher is stiffer, lower is calmer)
    hangOmega: 2.1, // spring frequency at which the eye comes round after the world has turned over
    cloudEase: 2, // 1/s, how quickly the aim follows the cloud top over the bird
  },
  input: {
    mouseDeadZone: 0.06, // fraction of half-screen
    mouseRange: 0.6, // pointer offset (fraction of half-screen) that maps to full input
    touchRadius: 70, // px of drag for full input
    doubleTap: 0.26, // s between two presses of a direction that make a trick gesture
    flickDistance: 110, // px the steering finger must travel within flickTime to flick a trick
    flickTime: 0.12, // s
    tapMax: 0.22, // s, longest touch of the steering finger that still counts as a tap (flaps)
    tapSlop: 14, // px a tap may move before it counts as a drag
    tapChain: 0.35, // s from a tap's lift within which the next touch flaps as it lands
    padDeadZone: 0.22, // fraction of the D-pad's radius round its centre that presses nothing
    invertY: false,
  },
  fjord: {
    // Plan (read when a level is created).
    fjordScale: 0.00055, // frequency of the fjord noise: a fjord every ~900 m
    fjordMin: 60, // m, half width of the narrowest reaches
    fjordMax: 120, // m, half width of the broadest
    shelfMax: 38, // m, widest flat strand between water and wall (huts stand on it)
    wall: 150, // m, horizontal run of a wall from the strand to the plateau's lip
    plateau: 150, // m, mean plateau height above the water
    plateauVar: 55, // m, plateau swell either way
    peaks: 110, // m, ridged peaks rising off the plateau, away from the walls
    treeline: 75, // m, spruce stop climbing here
    snowline: 185, // m, snow lies above this (on cliffs only on the ledges); ragged by noise
    snowRag: 45, // m the snowline wanders up and down
    snowfields: 0.5, // share of the plateau's hollows below the snowline that hold snowfields
    crag: 12, // m, ridged crags that buttress the walls
    crease: 0.86, // rounding of the crag and peak ridges (a sharp crease saws the skyline)
    bergCell: 110, // m, grid cell that may hold one iceberg
    lighthouseAhead: 260, // m along the fjord from the spawn to the lighthouse
    // Villages and waterfalls (pure layout, read when a level is created).
    villageCell: 900, // m, grid cell that may hold one fishing village on a strand
    villageChance: 0.75, // chance a cell's strand has a village
    villageAhead: 170, // m along the fjord from the spawn to the home village (on the right)
    villageShelf: 56, // m, the strand a village widens to
    villageReach: 140, // m along the shore over which the village's strand widens
    fallCell: 480, // m, grid cell that may hold one waterfall down a wall
    fallChance: 0.6, // chance a cell's wall has a waterfall
    fallAhead: 470, // m along the fjord from the spawn to the first waterfall
    fallDrop: 85, // m, the least drop a waterfall needs
    boatCell: 240, // m, grid cell that may hold a fishing boat out on the water
    boatChance: 0.22, // chance a boat cell has a boat
    seals: 0.3, // share of the big floes with a seal hauled out on them
    eagleCell: 700, // m, grid cell that may hold a sea eagle soaring over the walls
    // Atmosphere.
    aurora: 1, // brightness of the aurora curtains (they show as the stars come out)
    seaSmoke: 0.5, // low mist over the water, thickest at night
    mistTop: 22, // m, the sea smoke lies below this
    mistFar: 0.32, // distance haze: far walls fade in layers
    windows: 1, // brightness of hut windows and the lighthouse after dark
    beamSpeed: 0.5, // rad/s, the lighthouse beam's sweep
    dayHaze: 0.45, // share of the night's sea smoke and far haze left by day (clearer walls)
    fogCell: 150, // m, grid cell along the fjords that may hold a fog bank
    fogRange: 700, // m round the bird that fog banks are drawn
    // Painted ground and rock (rock.ts; live).
    rockRelief: 1, // strength of the walls' gullies and slabs (tilts the light)
    rockFar: 650, // m, the relief fades out by this distance (flat paint beyond)
    falls: 1, // brightness of the waterfalls (and their spray)
  },
  canyon: {
    // Plan (read when a level is created).
    canyonScale: 0.0006, // frequency of the canyon noise: a canyon every ~800 m
    floorMin: 38, // m, half width of the canyon floor in its narrowest reaches
    floorMax: 82, // m, half width of the floor where it opens out
    riverMin: 9, // m, half width of the river down the middle of the floor
    riverMax: 16,
    wall: 120, // m, horizontal run of a wall from the floor to the rim
    bands: 4, // rock bands in a wall: each a cliff over a bench
    cliff: 0.42, // share of a band's run taken by its cliff (the rest is the bench)
    plateau: 125, // m, mean height of the rim and the desert above it
    plateauVar: 16, // m, rim and plateau swell either way
    mesa: 70, // m, flat-topped mesas and buttes rising off the plateau
    archCell: 420, // m, grid cell that may hold one arch (in the canyon or out on the plateau)
    archTries: 6, // spots a cell tries for a canyon arch (the first also decides a plateau fin)
    greatAhead: 330, // m along the canyon from the spawn to the Great Arch
    greatSpan: 46, // m, half span of the Great Arch's opening
    greatRise: 62, // m, height of its opening
    hoodooCell: 24, // m, grid cell that may hold one hoodoo near the rim
    // Ground (pure layout, read when a level is created).
    talus: 0.2, // share of a cliff's rise its scree apron climbs at the foot
    talusRun: 0.22, // the apron's run out from the cliff foot, as a share of a band's run
    washScale: 0.0035, // frequency of the dry-wash noise: a wash every ~250 m
    washWidth: 4.5, // m, half width of a sandy wash bed
    washDepth: 0.8, // m, how deep a wash dips into the canyon floor
    gullyDepth: 3.5, // m, how deep a wash cuts into the plateau
    slickrock: 2.4, // m, swell of the bare slickrock domes on the benches and plateau
    roadOffset: 27, // m from a canyon's centre line to its dirt road (on one side)
    roadWidth: 2.3, // m, half width of the road
    ranchCell: 1100, // m, grid cell that may hold one ranch, on a wide stretch of floor
    ranchChance: 0.6, // chance a cell's wide stretch has a ranch
    ranchAhead: 150, // m along the canyon from the spawn where the first ranch is sought
    alcoveCell: 760, // m, grid cell that may hold one cliff dwelling in an alcove
    alcoveChance: 0.6, // chance a cell's wall has one
    alcoveAhead: 300, // m along the canyon from the spawn where the first is sought
    // Life (scatter).
    cattle: 6, // head of cattle grazing round a ranch
    hawks: 0.3, // chance a chunk has a hawk (or a pair of ravens) circling over it
    dustDevils: 0.1, // chance a chunk of open ground raises a dust devil now and then
    fences: 0.35, // share of the road (in stretches) with a post-and-wire fence beside it
    // Rock: per-pixel strata over the walls, arches and hoodoos (rock.ts).
    rockBand: 7.5, // m, height of one rock layer
    rockContrast: 0.5, // 0 every layer the same mean rock colour .. 1 the full palette
    rockSeam: 0.12, // darkening of the weathered seam under each ledge
    rockVarnish: 0.55, // desert varnish streaks hanging from the lip of each cliff
    archRings: 44, // rings along an arch's band (legs and span); smooth normals
    archSides: 14, // points round an arch's rounded cross-section
    hoodooSides: 12, // radial segments of a near hoodoo (far ones have 7)
    // Atmosphere and light.
    mist: 0.3, // dawn mist in the canyons (it burns off by day)
    mistTop: 30, // m, the dawn mist lies below this
    mistFar: 0.24, // dust haze: far mesas fade in layers
    hazeTop: 80, // m, by day a warm dust haze lies in the canyons below this
    mesasDistance: 3000, // m, how far the painted mesas on the horizon pretend to be
  },
  ground: {
    // Painted detail over the terrain's vertex colours (GroundDetail), all fading with distance.
    mottle: 0.24, // brightness swing of the broad paint patches
    strokes: 0.11, // brightness swing of the fine brush strokes on gentle ground
    strata: 0.12, // darkening of the rock bands on steep ground
    bump: 0.6, // strength of the small surface bumps the light catches
    warmth: 0.13, // warm/cool hue drift across the patches
    detailFar: 520, // m, beyond this the near detail (strokes, bumps) has faded out
  },
  jerusalem: {
    // Plan (read when a level is created).
    plateau: 64, // m, the Old City's ground inside the walls (it tilts a little, see the layout)
    wallHeight: 13, // m, the walls stand this far above the city's ground
    towerEvery: 46, // m between wall towers
    fabricRoof: 9, // m, the Old City's roofscape counts as soft ground this high
    townRoof: 11, // m, hill-town and new-city roofs count as soft ground this high
    forestCanopy: 9, // m, pine forest counts as soft ground this high
    hillScale: 0.0013, // frequency of the rolling Judean hills
    hills: 46, // m, swell of the hills either way
    wadiScale: 0.0009, // frequency of the wadi noise: a valley every ~1 km
    wadiDepth: 34, // m, how deep a wadi cuts below the hills
    wadiWidth: 150, // m, half width of a wadi from its floor to its rim
    terraceStep: 3, // m, rise of one olive terrace
    // Atmosphere and light.
    mist: 0.35, // morning mist pooled in the valleys (it burns off by day)
    mistTop: 46, // m, the valley mist lies below this
    mistFar: 0.2, // distance haze: far hills fade in layers
    hillsDistance: 3200, // m, how far the painted hills on the horizon pretend to be
    flood: 1, // floodlight on the walls and landmarks after dark
    lights: 1, // brightness of windows and lamps after dark
    // The lived-in country (world/jerusalem/; read when a level is created).
    roadWidth: 3, // m, half-width of a road
    pathWidth: 0.8, // m, half-width of a footpath
    roadScale: 0.0009, // frequency of the noise whose zero lines are the hill roads
    pathScale: 0.003, // ... and the footpaths (they peter out where pathMask is low)
    pathMask: 0.05, // noise level under which a footpath fades out
    wadiRoad: 24, // m from a wadi's floor line to the road along it
    bedWidth: 3.5, // m, half-width of a valley's dry pebble bed
    fieldCell: 32, // m, side of a walled field on the valley floors
    fieldAngle: 0.35, // rad, the field grid's turn off the world axes
    fields: 0.75, // chance a level, open cell of valley floor is a walled field
    terraceGrid: 7, // m, the marching grid that traces each terrace wall along its contour
    flocks: 0.4, // chance a chunk of open hills has a flock of goats or sheep
    swifts: 0.55, // chance a chunk over the roofs has swifts wheeling
    clutter: 0.6, // share of flat roofs with water tanks, washing or pots
    awnings: 0.55, // chance a house on a market street has a stall in front
    cypressLines: 0.45, // share of road length lined with cypresses
    // Stone and trees.
    bevel: 0.45, // m, rounded edge painted into box normals (widens to ~bevelPx px far away)
    bevelPx: 2, // px, the narrowest a painted bevel gets, so far edges stay soft
    weathering: 0.12, // brightness swing of the stone's weathering patches and run-off streaks
    coolShade: 0.6, // stone turned from the sun leans toward the sky's colour (cool shadows)
    foliageSoft: 0.85, // tree lobe normals: 0 flat facets, 1 a round crown (read at creation)
    foliageDetail: 1, // painted leaf clumps on tree crowns (colour dabs and a bumped normal)
  },
  /**
   * Eden: Tal and Hadar's wedding flight over the Highlands' country (world/eden/). Three
   * journeys in turn: to Tal's photo, to Hadar's, then to the venue for the two of them.
   */
  eden: {
    talAt: 1150, // m ahead of the spawn, Tal's meadow (searched round this for flat dry land)
    hadarAt: 2350, // m ahead, Hadar's garden
    venueAt: 3550, // m ahead, the venue
    swing: 320, // m the first and last stops sit to one side, the middle to the other
    search: 320, // m round each nominal spot searched for a good plateau
    siteFlat: 70, // m, radius of a photo site's level meadow
    siteBlend: 210, // m where it has blended back into the hills
    venueFlat: 180, // m, radius of the venue's level grounds (its trees stand at ~150)
    venueBlend: 380, // m where they have blended back
    plateauMin: 8, // m above the water, lowest a site's meadow sits
    plateauMax: 34, // m, highest
    photoHeight: 28.8, // m, a portrait's picture
    inviteHeight: 46.8, // m, the wedding invitation's picture at the venue
    photoLift: 7.2, // m from the ground to the frame's foot (room for the name plaque)
    venueScale: 1.56, // the venue's size (its plan, VENUE, is drawn at 1)
    beaconBright: 0.16, // Eden's beacons, dimmer than elsewhere so they never hide a picture
    lanterns: 70, // sky lanterns rising over the venue once the couple are reached (and at night)
    lanternRise: 2.2, // m/s a lantern rises
    lanternTop: 150, // m above the venue a lantern fades out
    lanternGlow: 2.4, // lantern brightness (over 1: bloom haloes it)
    lampGlow: 2.2, // the poolside lamps after dark
    cardSeconds: 7, // s a portrait's card stays up after an arrival
    inviteSeconds: 15, // s the wedding invitation's card stays up (it has more to read)
    finaleDelay: 5, // s after the venue's card goes before the invitation offers the full game
    reach: 40, // m from a beacon's axis that arrives (generous: a story, not a course)
    runIn: 250, // m from a stop's beacon within which the ribbon runs straight through it
    runOut: 120, // m the ribbon runs on past the beacon
    passHeight: 12, // m above the meadow the ribbon passes through the beacon's light
    wayTurn: 0.7, // rad, most a run of wisps on the way to a stop turns toward it (~170 m radius)
    waySway: 7, // m, most a run sways to either side of its line
    wayStray: 90, // m of hill a heading 1 rad off the way must save to be taken round it
    lakeAt: 560, // m ahead of the spawn, the heart-shaped lake (searched round for low ground)
    lakeAside: 200, // m to the side (the other side from Tal's meadow)
    lakeSize: 55, // m from the lake's centre to a lobe's edge
    lakeDepth: 2.5, // m below the water, the lake's floor
    roadDecor: 0.5, // chance a stretch of road (~75 m) gets a flower arch or a string of lights
    groves: 0.5, // chance a 300 m cell has a grove of blossom trees planted as a heart
    groveTrees: 28, // trees round a heart grove
    heartClouds: 0.1, // chance a cell has a pink heart cloud high over it
    doveFlocks: 0.3, // chance a cell has doves wheeling over it
    decorCells: 3, // cells either side of the bird's that are decorated
    petals: 500, // petals drifting round the camera
    petalBox: 70, // m, side of the box of air they drift in
    lightGlow: 2.6, // the fairy lights after dark (over 1: bloom haloes them)
    wordsHeight: 62, // m over the venue, the foot of "Tal ♥ Hadar" written in lantern light
    wordsWidth: 120, // m across the words
    wordsRise: 6, // s each light takes from the pool to its place
    wordsStagger: 7, // s from the first letter's lights to the last's
    wordsGlow: 2.2, // the words' lights (over 1: bloom haloes them)
  },
  /** The Highlands' lived-in landscape: rivers, farms, villages (world/highlands/). */
  highlands: {
    riverWidth: 7, // m, half-width of a river channel at its centre line
    riverWander: 0.45, // +- share the width swells and narrows along the river
    plainWidth: 46, // m from the river's centre where its flood plain ends
    plainHeight: 2.6, // m, the flood plain's height above the water
    clearings: 0.35, // share of the forest opened into glades
    roadOffset: 24, // m from the river's centre to the dirt road along one bank
    roadWidth: 2.6, // m, half-width of the road
    fieldCell: 34, // m, side of a field in the patchwork
    fieldAngle: 0.47, // rad, the patchwork grid's turn off the world axes
    fieldFarm: 0.42, // farmland (Terrain.farm) at a field's centre for it to be farmed
    village: 0.5, // chance a road plot gets a house (scaled up in a village's heart, down between)
    farmsteads: 0.1, // chance a pasture or meadow field has a farmstead
    smokeRise: 2.2, // m/s chimney smoke rises
    wallPieces: 6, // wall or fence pieces along a field's side (each follows the slope)
    flocks: 0.22, // chance a chunk has a flock of birds wheeling over it
    mist: 0.5, // valley mist at dawn (it lifts through the morning)
    mistTop: 26, // m, height the valley mist thins out by
    mistFar: 0.06, // far haze, all day: layers the distant ridges
  },
  /** Shared lighting and atmosphere: sun shadows, contact and cloud shadows, light shafts. */
  light: {
    shadowRange: 400, // m, half-size of the shadow map's box round the bird
    shadowMapSize: 4096, // texels per side
    shadowMapSizeTouch: 2048, // ... on touch devices (softer shadows, a quarter of the memory)
    shadowSoftness: 0.45, // m, blur of a shadow's edge
    shadowFadeStart: 0.62, // share of shadowRange where shadows begin to fade out with distance
    shadowFadeEnd: 0.92, // share of shadowRange where they are gone (inside the box's edge)
    shadowBias: -0.0004,
    shadowNormalBias: 0.25, // m, pushes the lookup off the surface (no acne on gentle slopes)
    shadowSunMin: 0.06, // sun height (sunDir.y) where shadows have faded out (low sun, night)
    shadowSunFull: 0.18, // sun height where shadows reach full strength
    contactStrength: 0.34, // darkness of a contact shadow at its centre
    contactWithShadows: 0.2, // ... where the shadow map draws the real shadow (ambient occlusion only)
    contactRange: 280, // m, contact shadows fade out by this distance
    contactSize: 0.85, // blob radius as a share of a tree's crown radius
    cloudScale: 0.0035, // 1/m: cloud-shadow patch frequency (smaller = bigger clouds)
    cloudCover: 0.56, // 0..1 noise threshold: higher = fewer, smaller cloud shadows
    cloudDriftZ: 1.2, // m/s the shadows drift along z (along x they keep world.cloudDrift)
    cloudSunMin: 0.03, // sun height where cloud shadows have faded out (dusk, night)
    cloudSunFull: 0.3, // sun height where they reach full strength
    shaftThreshold: 0.82, // luminance a pixel needs to send light down a shaft
    shaftReach: 0.75, // screen distance (uv) over which shafts fade from the sun
    shaftDecay: 0.95, // per-sample falloff along a shaft
  },
  /**
   * Per-level strengths of the shared lighting (0 = off; the quality preset gates them on top).
   * shadows: how dark a sun shadow is (1 = the sun fully blocked; lower reads as a painted shade).
   * clouds: how much a drifting cloud shadow dims the direct sun.
   * shafts: light-shaft brightness when the sun is in view.
   */
  levelLight: {
    highlands: { shadows: 0.62, clouds: 0.32, shafts: 0.5 },
    // haze: the low layer in the street canyons (up to hazeTop m); hazeFar: the distance haze.
    city: { shadows: 0.5, clouds: 0.22, shafts: 0.35, haze: 0.16, hazeTop: 30, hazeFar: 0.03 },
    karst: { shadows: 0.5, clouds: 0.22, shafts: 0.6 },
    // fog: banks lying low on the water at first light; reflect: the aurora in calm water
    // near the shore at night.
    fjord: { shadows: 0.55, clouds: 0.25, shafts: 0.5, fog: 0.75, reflect: 0.3 },
    jerusalem: { shadows: 0.6, clouds: 0.25, shafts: 0.45 },
    // bounce: warm light off the red walls into the canyon's shade; haze: dust in the canyons.
    canyon: { shadows: 0.6, clouds: 0.3, shafts: 0.4, bounce: 0.32, haze: 0.16 },
    // beams: shafts of sun through the sky's clouds onto the cloud sea (geometry, so medium has
    // them too; they follow the cloud-shadow preset); warm: the low sun's glow on the heaps;
    // lining: the silver edge of cloud tops seen against the sun.
    peaks: { shadows: 0.5, clouds: 0.25, shafts: 0.7, beams: 0.3, warm: 0.35, lining: 0.45 },
    atoll: { shadows: 0.55, clouds: 0.3, shafts: 0.55 },
    // giant: light off the ringed giant's lit face (a coloured fill from its side of the sky,
    // the ringlight at night); sun2: the second sun's soft fill from where it trails the first.
    ringmoon: { shadows: 0.5, clouds: 0.2, shafts: 0.5, giant: 0.32, sun2: 0.22 },
    eden: { shadows: 0.6, clouds: 0.28, shafts: 0.55 },
    maple: { shadows: 0.58, clouds: 0.28, shafts: 0.65 },
    salt: { shadows: 0.55, clouds: 0.3, shafts: 0.5 },
    dunes: { shadows: 0.6, clouds: 0.22, shafts: 0.55 },
    // A breaking storm: heavy cloud shadows (cover: their share of the sky, lower = more)
    // racing over the sea (drift: times the usual wind), the sun through the gaps in shafts.
    coast: { shadows: 0.55, clouds: 0.6, shafts: 0.85, cover: 0.42, drift: 2.6 },
    ivy: { shadows: 0.55, clouds: 0.25, shafts: 0.7 },
    glacier: { shadows: 0.5, clouds: 0.22, shafts: 0.7 },
    bayou: { shadows: 0.55, clouds: 0.25, shafts: 0.75 },
    // No air, so no cloud shadows, and shade is deeper (the Earth's own light fills it).
    orbit: { shadows: 0.72, clouds: 0, shafts: 0.5 },
    // Under the sea the light is the sea's own (`deep` below: depth, ripples of light, beams).
    deep: { shadows: 0.45, clouds: 0, shafts: 0.35 },
    // White paper takes every shadow, so soft ones; the clouds hang on threads and cast none.
    paper: { shadows: 0.5, clouds: 0, shafts: 0.35 },
    // Wool is soft, and so are its shadows; the clouds are sewn on and cast none.
    quilt: { shadows: 0.6, clouds: 0, shafts: 0.3 },
    // The sun hangs in the middle of the valley, so its light is the same all the way round.
    hollow: { shadows: 0.55, clouds: 0, shafts: 0.22 },
    gates: { shadows: 0.6, clouds: 0, shafts: 0.25 },
  },
  /** Adaptive resolution (AdaptiveScale): judged in one-second windows of frames. */
  adaptive: {
    slowMs: 21, // a frame longer than this is slow (~47 fps)
    hitchMs: 150, // a frame longer than this is a one-off hitch (tab switch, GC) and not counted
    slowShare: 0.5, // a window with more than this share of slow frames is slow
    fastShare: 0.1, // a window with less than this share is comfortably fast
    dropAfter: 2, // slow windows in a row before the resolution drops
    dropStep: 0.15, // render scale lost per drop
    raiseStep: 0.1, // render scale regained per raise
    raiseAfter: 6, // fast windows before a raise
    raiseHold: 12, // s: a drop this soon after a raise doubles the wait for the next raise
    raiseMax: 120, // fast windows, the longest that wait grows to
    floor: 0.55, // lowest render scale; below it Auto steps the preset down
  },
  /** Ground cover (GroundCover): grass tufts and flowers on the terrain's own lattice. */
  cover: {
    cell: 1.25, // m between tufts at full density
    sway: 0.22, // m of tuft-tip sway in the wind
    gustSpeed: 0.9, // how fast the gust fronts roll across the land
    refresh: 14, // m the bird moves before the ring is refilled
    rimFade: 0.3, // share of the ring (by area) over which tufts shrink toward its rim
    steep: 0.75, // lattice height range per lattice step above which ground is rock, not turf
  },
  world: {
    seed: 1337,
    chunkSize: 160,
    chunkRes: 40, // quads per chunk side (near LOD)
    farRes: 14, // quads per chunk side beyond lodDistance
    lodDistance: 420,
    waterLevel: 0,
    dayLength: 420, // seconds for a full dawn -> dusk -> twilight cycle
    treeCell: 11, // m, scatter grid for trees
    treeSway: 0.0025, // wind sway of tree crowns (m of push per m^2 of height up the tree)
    canopyHeight: 9, // m, dense forest counts as "ground" this high for soft skimming
    buildBudgetMs: 2, // chunk-building time per frame after which no new chunk is started
    cloudDrift: 3, // m/s
  },
  city: {
    // Street grid (the layout reads these when a city is created; the ground shader matches).
    superblock: 240, // m between avenue centre lines
    avenueHalf: 20, // half width of an avenue: 40 m boulevards with 4 m tree-lined sidewalks
    streetHalf: 6, // half width of a local street
    avenueBridges: 0.47, // share of avenues that cross a river on a bridge (the rest end at it)
    streetBridges: 0.05, // share of side streets that cross a river on a bridge
    medianHalf: 1.4, // half width of the planted median down each avenue (inner lanes at 2.75 m)
    canopy: 7, // m, park and forest canopy counts as soft ground this high
    // The waterfront (the layout and the ground shader read these when a city is created). The
    // grid is straight and the shore curves, so the grid stops at a bayside road that follows
    // the shore, with a promenade between it and the seawall.
    promenade: 10, // m from the seawall to the bayside road: railing, lamps and a row of trees
    bayRoad: 14, // m, width of the bayside road (two lanes each way)
    riverWalk: 7, // m, the walk along the top of each river bank, lined with cherry trees
    setback: 3, // m every building keeps from the bayside road's kerb and the river walk
    // Flying among buildings.
    avoidLook: 1.1, // s of flight scanned ahead for walls
    avoidSteer: 1.5, // how hard the bird veers toward the open side of a wall ahead
    avoidClimb: 1.2, // how hard it pulls up over a roof it can clear
    glance: 0.9, // fraction of the angle into a wall turned away on contact
    glanceSlow: 0.25, // speed lost against a wall, scaled by how head-on (about 0.04 per step head-on)
    lights: 1, // brightness of windows, neon and lamps after dark
    // Painterly facade pass (building shader, boxes only; no vertices). Hides the box facets.
    bevel: 1.5, // m, corners and roof edges are shaded as if rounded over this width (never < ~2 px)
    wash: 0.12, // brightness swing of the paint wash over walls and roofs
    streaks: 0.06, // darkening of the vertical weathering streaks (near only)
    baseShade: 0.28, // darkening at the foot of a wall (contact shadow from the street)
    skyGrade: 0.1, // walls lighten toward their tops (sky light), darken toward the street
    windowDepth: 0.45, // lintel shadow inside each window, light sill under it
    glassSky: 0.55, // glass towers mirror the sky at grazing angles and up high
    edgeLight: 0.1, // corners, rims and the painted cornice catch this much extra light
    cylinderSegments: 16, // sides of the shared cylinder (pillars, lanterns, tanks), smooth-shaded
    treeSoftness: 0.85, // how far tree normals lean from facets to a smooth crown (build time)
    // Wisp ribbons (CityWisps). Long straight avenue runs in one lane let a player line up once
    // and hold (over half the wisps with no turning at all), so runs change lanes and turn more:
    // the city should ask for steering about half the time. Every line is still checked clear
    // of the scenery, and a run falls back to a straight lane with the wide turn where a lane
    // change would clip something. See DESIGN's decisions log for the measurements.
    weaveLateral: 12, // m either side of the centre a run's lanes sit (past the 11 m magnet)
    weaveSharp: 1.6, // >1 flattens the sway into hold, swerve, hold (lane changes, not a zigzag)
    weavePeriod: 12, // wisps per there-and-back across the avenue (180 m, ~7 s at cruise)
    weaveMargin: 8, // m a lane-change line keeps from walls, pillars and decks (straight lanes 3.5)
    runMin: 4, // wisps straight down an avenue before the next turn
    runMax: 8,
    turnChance: 0.75, // runs that turn at the next crossing
    turnRadius: 30, // m, a tight quarter turn (~0.9 rad/s at cruise); the fallback arc is 40 m
    spiralChance: 0.35, // patterns that circle a tower (when one is near)
    // The volcano painted into the sky: how far away it pretends to be. Its foot sits on the
    // sea at this distance, so climbing sinks it a little below the horizon (400 m -> ~3.5 deg).
    mountainDistance: 6500, // m
    mountainFootFade: 0.05, // rad below the foot over which it dissolves into the haze
  },
  peaks: {
    // Plan (read when a level is created).
    cloud: 40, // m, mean height of the cloud sea's surface (the ground the bird skims)
    swell: 6, // m, long swells in the cloud sea, either way
    billow: 9, // m, rounded heaps of cloud on the swells, creased between
    dome: 26, // m, cloud heaps rising off the sea now and then
    heap: 6, // m, cloud piled against the foot of every spire
    spireCell: 100, // m, grid cell holding up to two spires
    spireMin: 13, // m, base radius of the smallest spires
    spireMax: 32, // m, base radius of the largest (before the cluster boost)
    spireTop: 330, // m, no summit rises above this (the ceiling is 420)
    spireLod: 520, // m, beyond this spires use the coarse mesh at the high draw distance (scaled with it)
    // (Spires whose flank is nearer than render.heroDetail use the finest mesh, with grooves.)
    gateAhead: 400, // m from the spawn to the Sky Gate (two spires and a bridge)
    gateHalf: 52, // m, each gate spire's centre off the line the bird flies
    bridgeY: 150, // m, the gate bridge's deck where it meets the rock
    bridgeSag: 5, // m, how far the deck sags in the middle
    // Life on the rock (pure layout, read when a level is created).
    ropeBridges: 0.3, // share of tall spires that hang a rope bridge to a neighbour
    flagLines: 0.3, // share that string a line of prayer flags to one instead
    ropeSpan: 120, // m, the farthest apart two spires' centres may be for a rope between them
    ropeClear: 10, // m every wisp ribbon keeps from a rope (they are soft, but never in the way)
    ledgeCover: 0.9, // share of the ledge spots wide enough that carry moss, grass, snow or a dwarf pine
    craneSpeed: 11, // m/s, cranes wheeling round their circle
    huts: 0.3, // share of the spires with an alcove that shelter a hermit's hut in it
    pavilions: 0.14, // share of the bare summits that carry a little pavilion
    flockCell: 900, // m, grid cell that may hold a flock of cranes wheeling over the sea
    flockChance: 0.6, // chance a flock cell has a flock
    flockTop: 395, // m, a flock that would have to fly higher than this to clear the summits is dropped
    gapCell: 650, // m, grid cell that may hold a gap in the cloud sea
    gapChance: 0.55, // chance a gap cell has one (only out on the open sea)
    gapMin: 34, // m, radius of the smallest gaps
    gapMax: 62, // m, of the largest
    gapFloor: 5, // m, the valley floor seen through a gap (the water plane is at 0)
    gapRim: 5, // m, cloud heaped round a gap's rim
    gapHome: [-80, 150], // m from the spawn (x, z) to the home gap, left of the opening glide
    // Diving into the cloud sea (the bird sinks in and is buoyed out; Config.flight.cloud*).
    softNear: 8, // m off a spire's reach inside which the cloud is solid floor again (rock under it)
    softFar: 30, // m off it beyond which the cloud is fully soft
    veilLight: 1.3, // brightness of the veil and plunge puffs against the mist's colour (the lit tops are brighter)
    veilMax: 0.78, // brightest channel of that colour (linear), so the puffs never bloom
    ripple: 1, // strength of the churned ring spreading on the cloud sea from a plunge
    // Atmosphere and light.
    mist: 0.75, // the cloud sea's breath: mist hugging its surface, dissolving the spires' feet
    mistRise: 30, // m above the cloud sea that mist reaches
    mistFar: 0.36, // distance haze: far spires fade in layers
    banks: 0.6, // opacity of the cloud banks drifting round the spires' waists
    bankChurn: 1, // how much the banks' puffs wander and swell, so each bank keeps changing shape
    seaDrift: 1.4, // m/s, the cloud sea's moving heaps and lobes ride the wind this fast
    heave: 2.2, // m, the cloud sea's surface swells and sinks this far (visual; under groundHeight)
    breath: 0.16, // rad/s, how fast a stretch of the cloud sea swells and sinks (~40 s a breath)
    billowDetail: 0.55, // strength of the cauliflower lobes painted on the cloud sea
    glow: 0.3, // how much the cloud sea glows with the sky's light (clouds are never dark)
    summitsDistance: 5000, // m, how far the painted snow peaks on the horizon pretend to be
    lanterns: 1, // brightness of temple and bridge lanterns after dark
    // Granite (granite.ts; live).
    rockRelief: 1, // strength of the joints and pillowed blocks (tilts the light)
    rockFar: 420, // m, the relief and fine paint fade out by this distance (off on low)
    ledgeMoss: 1, // moss and turf wherever the rock faces the sky
    snowline: 228, // m, snow lies on ledges and summits above this
    snowRag: 22, // m the snowline wanders up and down
  },
  atoll: {
    // Plan (read when a level is created).
    cell: 1100, // m, grid cell that may hold one atoll (centres jitter a little, so rings never cross)
    radiusMin: 220, // m, reef ring radius of the smallest atolls
    radiusMax: 340, // m, of the largest (the home atoll is bigger)
    homeRadius: 540, // m, the home atoll round the spawn, with the high island in its lagoon
    homeAhead: 330, // m from the spawn to the home atoll's centre
    reefWidth: 34, // m, half width of the reef flat
    lagoonDepth: 7, // m, the lagoon floor's mean depth
    ocean: 42, // m, depth of the open ocean between atolls
    // Diving under the water (the flight model's soft cloud constants, Config.flight.cloud*).
    diveShallow: 3.5, // m of water under which the bird cannot dive at all
    diveDeep: 8, // m of water over which it dives fully (a lagoon's ~7 m lets it most of the way)
    diveLook: 10, // m round the bird within which the shallowest seabed counts
    diveNear: 8, // m off a rock's cap inside which it cannot dive (the stem runs on down)
    diveFar: 25, // m off it beyond which it dives fully
    diveTint: 0.45, // how far the bird's underwater tint leans from the water's colour to the deep blue
    motu: 2.6, // m, height of the palm islets on the reef above the water
    motuShare: 0.5, // about this share of every reef carries islets
    canopy: 8, // m, palm and jungle canopy counts as soft ground this high
    islandChance: 0.3, // chance an atoll other than home has a smaller high island
    islandRadius: 175, // m, base radius of the home high island
    islandHeight: 165, // m, the summit of its fang (the ceiling is 300)
    solidAbove: 8, // m, land higher than this counts as solid for the look-ahead (the island)
    rockCell: 60, // m, grid cell that may hold one mushroom rock in a lagoon
    rockMin: 8, // m, cap radius of the smallest mushroom rocks
    rockMax: 17, // m, of the largest
    rockLod: 450, // m, beyond this rocks use the coarse mesh (chosen when chunks change)
    crest: 0.75, // m the reef crest rises in patches (bare rubble and tide pools at low water)
    sandbars: 1, // 0..1 strength of the sand bars on the lagoons' sand flats
    villageChance: 0.45, // chance an atoll other than home has a fishing village off an islet
    homeVillage: 2.3, // rad round the home island (from +z) of its village's beach
    jungle: 0.32, // share of island cells that hold a jungle tree (the ground paints the rest)
    // Life (scatter, within prop distance).
    canoes: 0.05, // chance an 18 m cell of beach has an outrigger canoe pulled up on it
    villageCanoes: 0.5, // ... near a village
    nets: 0.03, // chance a cell of the shallows has a fishing net on poles (near a village 0.35)
    fires: 0.012, // chance a cell of an islet's beach has a cooking fire (villages have two or three)
    smokeRise: 1.1, // m/s, how fast the cooking fires' smoke rises
    coral: 0.6, // density of the coral heads on the lagoon knolls
    fish: 0.3, // chance an 80 m cell of lagoon has a school of fish
    turtles: 0.08, // ... a turtle
    rays: 0.08, // ... an eagle ray
    paddlers: 0.07, // ... a canoe out paddling
    seabirds: 0.3, // chance a chunk has frigatebirds or terns overhead
    // Atmosphere and light.
    clarity: 0.8, // how clear the water is: 0 opaque (other levels), 1 glass-clear over the sand
    surf: 1, // brightness of the surf breaking on the outer reefs
    glow: 1, // bioluminescence in the surf after dark
    windows: 1, // brightness of bungalow windows and boat lanterns after dark
    mistFar: 0.16, // sea haze: far atolls fade into the horizon
    // The painted ground (land.ts).
    crowns: 1, // strength of the painted crown carpet on the jungle (tint, dark gaps, domes)
    crownSize: 5, // m, spacing of the painted crowns
    crownFar: 1400, // m, beyond this the crowns have faded out
    foam: 1, // the shore's swash: height of its reach and strength of its lace of foam
    tidePools: 1, // the reef flat's rubble, coralline crust and tide pools
    cumulusDistance: 25000, // m, how far the painted cumulus towers on the horizon pretend to be
    cumulusBase: 600, // m, their flat bases' height
  },
  ringmoon: {
    // Plan (read when a level is created).
    depth: 5, // m, the shallow sea's mean depth over its moss beds
    isleScale: 0.0024, // frequency of the islet noise: a table of moss every ~400 m
    isleShare: 0.48, // about this share of the sea carries islets (~46 % land: islets and channels)
    isleTop: 3.2, // m, the islets' moss tables above the water (terraces rise a little higher)
    landScale: 0.0006, // frequency of the mainland noise: broad land a kilometre or two across
    landShare: 0.24, // about this share of the world is mainland (on top of the islets)
    hillHeight: 46, // m, the tallest rolling moss hills inland
    canopy: 9, // m, coil fronds and reed fans on the islets count as soft ground this high
    spireCell: 64, // m, grid cell that may hold one basalt spire
    spireMin: 6, // m, base radius of the slimmest spires
    spireMax: 13, // m, of the stoutest
    spireLow: 38, // m, height of the shortest spires
    spireHigh: 150, // m, of the tallest (the ceiling is 320)
    lean: 0.15, // most a spire leans: metres sideways per metre up
    spireLod: 460, // m, beyond this spires use the coarse mesh (chosen when chunks change)
    // The ship: an old seed-pod vessel resting on four legs in the shallows ahead of the spawn.
    shipAhead: 470, // m from the spawn to the ship's middle
    shipYaw: 1.25, // rad, its long axis turned almost across the view, so it reads end to end
    shipLength: 88, // m, half its length
    shipWidth: 30, // m, half its beam
    shipHeight: 18, // m, half the hull's height
    shipBelly: 27, // m, the underside above the water: room to fly beneath it
    legRadius: 2.4, // m, each leg's thickness (solid)
    // Alien things on the land, all one family (ivory shell, copper, teal light).
    propCell: 130, // m, grid cell that may hold one group of alien things
    podChance: 0.22, // chance a cell on land holds a few landing pods (soft, glided over)
    crystalChance: 0.24, // chance it holds crystal clusters instead (soft)
    beaconChance: 0.07, // chance it holds a beacon tower instead (solid, on bigger land)
    beaconHeight: 50, // m, a beacon tower's height (each varies a little)
    ringSpin: 0.35, // rad/s, how fast a beacon's rings turn
    // Atmosphere and light.
    clarity: 0.55, // how clear the shallows are: the moss beds show through (0 opaque, 1 glass)
    mistFar: 0.22, // sea haze: far spires fade into the jade horizon
    giantSize: 0.2, // rad, angular radius of the ringed gas giant in the sky
    giantAz: 0.35, // rad, its azimuth from the spawn's heading (positive: to the left)
    giantEl: 0.3, // rad, its height above the horizon
    sun2: 0.42, // rad the second, smaller sun trails the first round the sky
    glow: 1, // brightness of the reed tips, ship lights and pods after dark
    // Spires (read when a level is created): sides and rings of the lathed meshes.
    spireSides: 14, // near mesh (within spireLod): the painted column facets do the rest
    spireRings: 26, // near mesh rings, bunched toward the crown
    farSides: 8, // coarse mesh beyond spireLod (6 read as a hexagon on the skyline)
    farRings: 10,
    // Painted basalt on the spires and the terrace steps (rock.ts; live).
    columns: 16, // basalt columns round a spire (flat faces with joints between)
    relief: 2, // strength of the columns' facets and the drum cracks (tilts the light)
    cracks: 0.4, // darkness of the cracks between the column drums
    rockFar: 520, // m, the relief fades out by here (flat paint beyond)
    // The painted ground (land.ts; live).
    moss: 1, // the moss cushions on the islets and hills (tint, dark gaps, domes)
    mossSize: 0.7, // m, spacing of the painted cushions
    seabed: 1, // ripples, moss beds and spore glow on the sea floor
    foam: 1, // the shore's swash: its reach and its lace of foam
    tidePools: 1, // tide pools on the shore flats and the terrace steps
    sandbars: 1, // 0..1 strength of the sand bars in the open shallows (read when created)
    // The explorers' camp by the ship (read when a level is created).
    campAlong: 82, // m along the ship's length (toward the right end) to the camp's sand spit
    campOut: 78, // m out from the ship's side, toward the spawn
    campRadius: 44, // m, the spit's half length (half as wide)
    // Life (scatter, within prop distance).
    outposts: 0.75, // share of lander groups with an explorers' outpost (habs, mast, lit path)
    bulbs: 0.09, // chance a 12 m cell of moss has a cluster of glow bulbs
    fish: 0.35, // chance a 70 m cell of shallows has a school of glowing fish
    herds: 0.6, // chance a 220 m cell of mainland hills has a herd of grazers
    floaterCell: 300, // m, grid cell that may hold one drifting floater
    floaters: 0.45, // chance a floater cell has one
    steps: 0.35, // density of the basalt column steps on the islet terraces
  },
  karst: {
    // Plan (read when a level is created).
    riverScale: 0.0008, // frequency of the river noise: a river every ~700 m
    riverMin: 24, // m, half width of the narrowest reaches
    riverMax: 44, // m, half width of the broadest
    pillarCell: 72, // m, grid cell holding up to two pillars
    pillarMin: 12, // m, base radius of the smallest pillars
    pillarMax: 34, // m, base radius of the largest (before the dense-cluster boost)
    pillarTop: 250, // m, no summit rises above this (the ceiling is 320)
    pillarLod: 480, // m, beyond this pillars use the coarse mesh (chosen when chunks change)
    pillarSeg: 32, // radial segments of the hero pillar mesh (within render.heroDetail)
    pillarRings: 36, // rings of the hero pillar mesh
    flutes: 1.0, // strength of the rock shader's vertical solution flutes (normal tilt)
    streaks: 0.4, // darkness of the rock shader's rain streaks down the walls
    mossLedges: 0.75, // rock-shader moss on sky-facing rock (ledges, shoulders)
    canopy: 9, // m, bamboo and groves count as soft ground this high
    roofs: 11, // m, a village's roofs count as soft ground this high (at its heart)
    terraceStep: 1.1, // m, rise of one paddy terrace
    terraceHills: 6, // m, the paddy country swells into hills this high, terraced all the way up
    fieldCell: 26, // m, paddy fields are cut across the terraces on this grid
    pathScale: 0.0016, // frequency of the footpath noise: a path every ~300 m
    pathWidth: 1.3, // m, half width of a footpath
    towpath: 7, // m from the waterline to the towpath along each bank
    bridgeCell: 620, // m, grid cell that may hold one bridge (where a path crosses the river)
    bridgeChance: 0.85, // share of the cells that try
    bridgeMaxHalf: 36, // m, only reaches narrower than this (half width) are bridged
    bridgeSpawn: 520, // m, the opening run along the river stays open
    bridgeRise: 8, // m, the deck's crown above the water
    bridgeWidth: 6, // m, deck width
    bridgeEase: 16, // m along the river over which the flight floor ramps up over a bridge
    pagodaChance: 0.12, // share of the modest summits that carry a pagoda
    boulders: 1, // scree boulders at a pillar's foot (x 4 + radius / 4)
    vines: 1, // vine curtains down a pillar's walls (x 2 + height / 28, at most 10)
    paddyMirror: 0.85, // how much a flooded paddy mirrors the sky
    life: 0.16, // chance a 22 m cell of open valley has a buffalo or a farmer in it
    // Atmosphere.
    mist: 0.85, // valley mist at dawn; it thins through the day and gathers again at dusk
    mistTop: 55, // m, the mist lies below this
    mistFar: 0.42, // distance haze: far pillars fade in layers, like ink washes
    riverMist: 0.8, // opacity of the mist sheets lying over the river at dawn (gone by midday)
    riverMistCell: 70, // m, grid cell that may hold one river mist sheet
    riverMistRange: 700, // m, river mist is laid out (and fades out) within this
    riverMistRefresh: 40, // m the bird moves before the river mist is laid out again
    ridgeDistance: 2600, // m, how far the painted ridges on the horizon pretend to be
    lanterns: 1, // brightness of lanterns after dark
  },
  salt: {
    // Plan (read when a level is created).
    film: 0.3, // m of water over the flooded salt (the mirror's depth)
    crust: 0.16, // m the dry crust stands above the water
    dryScale: 0.0011, // frequency of the dry-crust noise: a patch every ~900 m
    dry: 0.32, // share of the flats that is dry crust, roughly
    openRun: 520, // m round the spawn and on to the home island that stay flooded
    islandCell: 950, // m, grid cell that may hold one island
    islandChance: 0.55, // share of the cells with an island
    islandMin: 85, // m, the smallest island's radius
    islandMax: 190, // m, the largest
    islandHeight: 0.3, // an island's height over its radius (varies 0.7-1.25x)
    homeAhead: 440, // m from the spawn to the home island's centre, straight ahead
    homeRadius: 165, // m
    homeHeight: 56, // m, the home island's summit
    apron: 0.22, // share of an island's radius its ring of dry salt reaches out past the shore
    lagoonCell: 1300, // m, grid cell that may hold one flamingo lagoon
    lagoonChance: 0.5, // share of the cells with a lagoon
    lagoonDepth: 1.3, // m under the film at a lagoon's middle
    worksCell: 1500, // m, grid cell that may hold one salt works
    worksChance: 0.45, // share of the cells with one
    moundRow: 5.5, // m between rows of salt mounds
    moundStep: 4.2, // m between mounds along a row
    cactus: 1, // cacti on the islands (density multiplier)
    canopy: 5, // m, cacti count as soft ground this high where they stand thickest
    flamingos: 1, // flamingos in the lagoons (density multiplier)
    // Look.
    mirror: 0.92, // how strongly the flooded salt mirrors the sky and the islands
    clarity: 0.55, // how much of the white salt under the film shows when looking down
    volcanoDistance: 9000, // m, how far the painted volcanoes pretend to be
    haze: 0.08, // distance haze over the salt (the far islands fade into it)
    lights: 1, // brightness of the lodge's windows and lamps after dark
  },
  dunes: {
    // Plan (read when a level is created).
    floor: 3, // m, the corridors' gravel floor over the water
    ridgeSpacing: 500, // m between the great dune ridges (draa), which run along z
    ridgeMin: 30, // m, the lowest ridge's crest over the floor
    ridgeMax: 86, // m, the highest
    meander: 75, // m a ridge's line wanders either side
    windward: 5, // a ridge's gentle side: width over height (~11 degrees)
    slip: 1.7, // its slip face: width over height (~30 degrees)
    ripple: 95, // m between the small transverse dunes across the ridges' flanks
    rippleHeight: 9, // m, their tallest
    ergScale: 0.00028, // frequency of the erg's regions (low dune fields to mountains of sand)
    ergMin: 0.35, // the low fields' ridges, as a share of the usual
    ergMax: 1.55, // the mountains'
    peaks: 0.45, // how far a ridge's summits rise out of its crest (share of its height)
    starCell: 2600, // m, grid cell that may hold one star dune
    starChance: 0.4, // share of the cells with one
    homeStar: 112, // m, the Mother Dune's summit over the floor
    oasisCell: 1500, // m, grid cell that may hold one oasis
    oasisChance: 0.55, // share of the cells with one
    homeAhead: 720, // m from the spawn to the home oasis, down the corridor
    ruinCell: 3000, // m, grid cell that may hold a buried city
    ruinChance: 0.4, // share of the cells with one
    caravanCell: 2000, // m, grid cell that may start a caravan
    caravanChance: 0.5, // share of the cells with one
    caravanSpeed: 1.15, // m/s, a camel's walk
    palms: 1, // palms round the oases (density multiplier)
    balloonCell: 1100, // m, grid cell that may hold a hot-air balloon
    balloonChance: 0.4, // share of the cells with one
    herdCell: 1600, // m, grid cell that may hold a herd of gazelles
    herdChance: 0.45, // share of the cells with one
    herdSpeed: 6, // m/s, a herd's average pace round its loop (bounding)
    herdRest: 36, // s between the herd's near stops
    falcons: 1, // how often a falcon comes to fly alongside (multiplier)
    canopy: 7, // m, a palm grove counts as soft ground this high where it stands thickest
    // Look.
    ridgeDistance: 9000, // m, how far the painted dune ridges pretend to be
    haze: 0.03, // distance haze over the sand (the far ridges fade into it)
    milkyWay: 1, // brightness of the Milky Way after dark
    lights: 1, // brightness of the fires, windows and lanterns after dark
  },
  coast: {
    // Plan (read when a level is created).
    coastScale: 0.00032, // frequency of the land-and-sea noise: long walls, a headland every ~3 km
    wiggle: 0.12, // strength of the finer noise that bites coves and pushes out points
    jag: 0.0045, // bays and buttresses tens of metres across in the wall's line
    landBias: 0.04, // added to the noise: a little more land than sea
    tilt: 0.00045, // per m across the coast: one endless coastline, never enclosed bays
    cliffMin: 60, // m, the lowest cliff away from a cove
    cliffMax: 175, // m, the highest
    cliffScale: 0.0009, // frequency of the cliffs' height along the coast
    openingCliff: 150, // m, the wall along the opening, at least
    wall: 7, // m, the cliff face's width at its foot (plus a share of its height)
    nearRes: 52, // quads per terrain chunk side near the bird (finer than other levels: sheer walls)
    farRes: 24, // quads per side beyond the LOD distance
    crag: 0.05, // buttresses and gullies down the face, as a share of its height
    rib: 5, // m the face's ribs and gullies push its line in and out
    moor: 34, // m the plateau rises inland, in long swells
    bed: -24, // m, the sea floor off the cliffs
    stackCell: 420, // m, grid cell that may hold one sea stack
    stackChance: 0.5, // share of the cells with one (only under walls over stackCliff)
    stackCliff: 110, // m, the least cliff a stack stands under
    stackNear: 85, // m, the least water between a stack and its cliff's foot (the low runs pass inside)
    stackFar: 50, // m, the most water added at random
    stackMin: 12, // m, the shortest stack's half length
    stackMax: 22, // m, the longest
    openingLane: 24, // m out from the foot the opening's lane runs
    oldManAhead: 520, // m from the spawn to the Old Man, along the coast
    oldManGap: 30, // m of sea between the lane and the Old Man's flank
    lightAhead: 650, // m beyond the Old Man to the home lighthouse, along the coast
    lightCell: 1500, // m, grid cell that may hold a lighthouse on a headland
    lightChance: 0.8,
    villageCell: 1900, // m, grid cell that may hold a harbour village in a cove
    villageChance: 0.6,
    villageReach: 95, // m, a village's houses reach this far from its harbour
    fieldCell: 46, // m between the walls of the clifftop fields
    canopy: 2.5, // m, gorse counts as soft ground this high where it grows thickest
    // Look.
    rough: 0.85, // how rough the sea runs: swell, whitecaps (0 calm)
    surf: 1, // the foam breaking at the cliffs' feet
    swell: 2.4, // m from crest to trough of the swell the sea heaves on
    swellLength: 130, // m between crests (deep water: a 9 s swell running in at 14 m/s)
    crash: 1, // how much white water a crest throws up a cliff it meets (0 none)
    crashHeight: 60, // m, the highest a wave climbs the tallest walls
    crashOff: 8.5, // m the climbing water stands off the foot (clear of the face's ribs)
    crashRange: 700, // m from the bird within which crests throw spray
    // The storm (squalls passing over: rain, lightning, gusts).
    wind: 11, // m/s the squalls drift and the rain slants with (along the coast, a little onshore)
    squallCell: 1000, // m, grid cell (drifting with the wind) that may hold one squall
    squallChance: 0.7, // share of the cells with one at a time
    squallMin: 170, // m, radius of the smallest squall's rain
    squallMax: 300, // m, the largest
    squallLife: 260, // s a squall builds, rains and dies over (then another forms elsewhere)
    squallBase: 205, // m, the dark cloud base the rain falls from
    rainDensity: 1.3, // how thick a curtain looks seen across its middle
    rainNear: 1, // the streaks of rain round the bird inside a squall
    rainGloom: 0.4, // how much a squall's shadow dims the light on the bird inside it
    strikeGap: 6, // s, a squall at its height may strike once in each such span
    strikeChance: 0.55, // share of those spans that strike, at full strength
    flash: 1, // how brightly a strike lights the scene (near it)
    gust: 1, // how hard the gusts lift and rock the bird (0 still air)
    gustLift: 3.2, // m/s of lift at the top of a gust
    gustDrift: 2.5, // m/s the gusts carry the bird along the wind
    haze: 0.016, // distance haze over the sea
    headlandsDistance: 8000, // m, how far the painted headlands pretend to be
    rain: 0.75, // the rain curtains hanging under the far squalls
    rainbow: 0.55, // the rainbow opposite a low sun
    lights: 1, // brightness of the windows and lamps after dark
    beamSpeed: 0.55, // rad/s, the lighthouses' beams
    beam: 0.45, // the beams' strength far from a lamp (thinned close to one)
  },
  ivy: {
    // Plan (read when a level is created; the ground shader matches the grid).
    avenuePitch: 130, // m between avenue centre lines (avenues run along z)
    streetPitch: 100, // m between cross-street centre lines (streets run along x)
    avenueHalf: 14, // half width of an avenue, kerb to kerb
    streetHalf: 9, // half width of a cross street
    setback: 4, // m every building keeps from the kerb
    plaza: 30, // m round each crossing kept clear of buildings (room for a turn)
    hills: 12, // m of rolling land under the city
    wetScale: 0.0009, // frequency of the flooded districts
    wet: 0.3, // flooded-district threshold on that noise (higher: fewer)
    canal: 2.2, // m a flooded street lies under the water
    districtScale: 0.0007, // frequency of downtown / midtown / wild districts
    parkChance: 0.12, // share of built blocks that are parks gone wild
    towerMin: 60, // m, the shortest tower downtown
    towerMax: 150, // m, the tallest
    broken: 0.35, // share of towers whose tops have fallen in
    highwayChance: 0.16, // share of avenues carrying an elevated highway
    deckClear: 12, // m from the street to a highway deck's underside
    deckHalf: 9, // half width of a deck
    deckThick: 1.6, // m, a deck's thickness (with its parapet)
    span: 32, // m between a highway's columns
    spanGone: 0.12, // share of spans that have fallen
    homeAhead: 800, // m from the spawn to the Crown Tower, down the flooded avenue
    crownHeight: 150, // m, the Crown Tower's broken roof
    crownHalf: 16, // half width of the Crown Tower
    crownTree: 30, // m, the great tree's crown over the roof
    pond: 72, // m, the reflecting pool round the Crown Tower
    wheelRadius: 26, // m, the old Ferris wheel
    canopy: 9, // m, a thick wood counts as soft ground this high
    trees: 1, // trees everywhere (density multiplier)
    deer: 1, // deer in the streets and parks (density multiplier)
    // Look.
    mist: 0.55, // morning mist lying in the streets
    mistTop: 16, // m, the mist's top
    haze: 0.05, // distance haze (the far skyline fades into it)
    skylineDistance: 7000, // m, how far the painted skyline pretends to be
    ivy: 1, // how much of each wall the ivy covers (multiplier)
    motes: 360, // seeds drifting in the sun by day, fireflies by night
    fireflies: 1, // brightness of the fireflies after dark
  },
  glacier: {
    // Plan (read when a level is created).
    riftScale: 0.00062, // frequency of the rift noise: a channel of open water every ~800 m
    riftMin: 38, // m, half width of a rift's water in its narrowest reaches
    riftMax: 66, // m, half width where it opens out
    seaScale: 0.00034, // frequency of the open sea's noise (where the shelf has broken away)
    sea: 0.3, // threshold on it: higher, less open sea
    seaClear: 1100, // m round the spawn kept shelf (the opening runs down a rift)
    face: 9, // m, horizontal run of an ice cliff from the water to the shelf's lip
    shelf: 44, // m, mean height of the shelf's top above the water
    shelfVar: 9, // m it swells either way
    nunatak: 150, // m, the tallest rock peaks standing through the shelf
    nunatakShare: 0.42, // threshold on the peaks' noise (higher: fewer)
    nearRes: 64, // quads per terrain chunk side near the bird (2.5 m: sheer ice cliffs)
    farRes: 26, // quads per side beyond the LOD distance
    archCell: 420, // m, grid cell that may hold one ice arch across a rift
    archChance: 0.9, // chance a cell's rift gets an arch
    gateAhead: 380, // m down the rift from the spawn to the Blue Gate
    bergCell: 150, // m, grid cell that may hold one iceberg
    stationCell: 1500, // m, grid cell that may hold a research station on the shelf
    stationChance: 0.65,
    stationAhead: 240, // m down the rift from the spawn to the home station (on the right)
    colonyCell: 700, // m, grid cell that may hold an emperor penguin huddle
    colonyChance: 0.5,
    whaleCell: 900, // m, grid cell of open sea that may hold a whale
    whaleChance: 0.55,
    poolScale: 0.0065, // frequency of the meltwater pools' noise (one pond every ~250 m)
    pools: 0.5, // threshold on it: higher, fewer and smaller pools
    poolBack: 45, // m, pools lie at least this far back from the lip
    streamScale: 0.0021, // frequency of the meltwater streams' noise (one every ~500 m)
    streamWidth: 2.8, // m, a stream's half width
    meltDepth: 1.1, // m a pool or stream lies below the snow
    seracCell: 26, // m, grid cell that may hold one serac (a leaning tower of ice) near an edge
    seracChance: 0.42,
    seracBand: 60, // m back from the water's edge that seracs stand in
    shipChance: 0.6, // chance a station has an icebreaker moored at the ice below it
    wreckCell: 2600, // m, grid cell that may hold an old ship frozen into a rift
    wreckChance: 0.35,
    wreckAhead: 760, // m down the rift from the spawn to the home wreck (on the left)
    flagEvery: 48, // m between the route flags along a sled track
    penguinCell: 520, // m, grid cell that may hold a group of penguins porpoising
    penguinChance: 0.6,
    orcaCell: 1100, // m, grid cell of open water that may hold a pod of orcas
    orcaChance: 0.5,
    // Look (live).
    seaSmoke: 0.45, // low mist over the water, thickest in the polar night
    mistTop: 14, // m, the sea smoke lies below this
    haze: 0.05, // distance haze (far ice fades into it)
    rangeDistance: 9000, // m, how far the painted mountains pretend to be
    sundogs: 1, // brightness of the halo and sundogs round a low sun
    dust: 320, // diamond-dust crystals glinting round the bird
    glints: 1, // brightness of the glints on the snow and the dust
    iceGlow: 1, // strength of the blue light through thin ice (arch undersides, berg edges)
    windows: 1, // brightness of the stations' windows after dark
    falls: 1, // brightness of the meltwater falls off the lip (and their spray)
    calveEvery: 26, // s between calvings near the bird, on average
    calveNear: 130, // m, the nearest a calving cliff stands to the bird
    calveFar: 300, // m, the farthest (it must be seen and heard)
    calveLoud: 1, // loudness of a calving's boom
    petrelsEvery: 55, // s between snow petrels coming to fly alongside, on average
    petrelsStay: 18, // s they stay
  },
  bayou: {
    // Plan (read when a level is created).
    chanScale: 0.00105, // frequency of the first channel noise: a bayou every ~480 m
    chanScale2: 0.0016, // the second family, crossing the first (junctions, oxbows)
    chanMin: 13, // m, half width of a channel's water at its narrowest
    chanMax: 24, // m, where it opens out
    lakeScale: 0.0005, // frequency of the open lakes' noise (one every ~2 km)
    lake: 0.4, // threshold on it: higher, fewer and smaller lakes
    homeAhead: 560, // m from the spawn to Moon Lake's centre, down the home channel
    homeRadius: 230, // m, Moon Lake's radius (stretched 1.2x across the way in)
    homeChannel: 16, // m, half width of the home channel the flight opens down
    islet: 30, // m, radius of the Old Cypress's islet
    giant: 44, // m, the Old Cypress's crown top over the water
    bed: 1.6, // m, depth of open water
    bank: 9, // m from the waterline to the top of a hammock's bank
    hammock: 1.1, // m, mean height of the land over the water
    canopy: 16, // m, the forest counts as soft ground this high where it stands thickest
    fringe: 7, // m, the mangrove fringe's height along the water's edge
    marsh: 0.3, // share of the land that is open sawgrass marsh
    cypressCell: 16, // m, grid cell that may hold one cypress standing in the water
    forestCell: 11.5, // m, grid cell for one tree of the hammock forest (smaller: denser, dearer)
    groveScale: 0.0045, // frequency of the groves' noise (where cypresses gather in a lake)
    groves: 0.3, // threshold on it: higher, fewer groves
    cabinCell: 560, // m, grid cell that may hold one stilt cabin on a bank
    cabinChance: 0.6,
    steamerCell: 2300, // m, grid cell that may hold an old paddle steamer sunk in a lake
    steamerChance: 0.55,
    lilies: 1, // lily pads in the lakes' still water (density multiplier)
    egrets: 1, // egrets and herons in the shallows (density multiplier)
    gators: 1, // alligators lazing in the channels (density multiplier)
    // Look (live).
    mist: 0.45, // low mist over the water, thickest at night and first light
    mistTop: 8, // m, the mist's top
    haze: 0.05, // distance haze (the far trees fade into it)
    treelineDistance: 3800, // m, how far the painted treeline pretends to be
    moon: 1, // size of the big low moon over the water (1 = about four times the sun's disc)
    motes: 520, // fireflies drifting round the bird after dark (gnats and pollen by day)
    fireflies: 1, // brightness of the fireflies after dark
    lights: 1, // brightness of the cabins' windows and lanterns after dark
    moss: 1, // how much Spanish moss hangs from the cypresses and oaks (geometry; on creation)
    leafSoft: 0.8, // 0..1 how far a crown's facets round into one soft mass (geometry; on creation)
    leafDetail: 1, // strength of the leaf dabs painted on the crowns near the bird
    // Drawing the forest (live, but for the slices).
    treeEdge: 185, // m inside the draw distance the forest ends: farther, its chunks aren't in yet
    treeRise: 190, // m over which trees rise out of the ground on the way in from that edge
    propRise: 70, // m, the same for reeds, lilies, knees and birds, inside smallPropDistance
    refresh: 60, // m the bird flies between refills (the trees' details follow it this closely)
    treeDetail: 0.6, // of the preset's treeDetail: the crowns match, so detail may end nearer
    treeFar: 0.8, // of the preset's treeFar
    treeFarLow: 210, // m, the same on a preset without distant shapes (low)
    slices: 16, // compass slices of the forest, those out of view not drawn (on creation)
  },
  orbit: {
    // The bird's flight up here (World.air, on top of its own tuning; live).
    air: {
      speed: 0.65, // cruise ~43 m/s against 26
      topSpeed: 0.45, // ~99 m/s flat out
      turn: 1.4, // the turning circle stays near the usual one
      bleed: 0.35, // speed barely fades: the bird coasts
      gravity: 0.35, // a climb hardly slows it, a dive hardly speeds it
      climb: 1.95, // ~67 deg nose-up
      dive: 1.35, // ~66 deg nose-down
      ease: 1,
      tempo: 1,
      lift: 1,
      stroke: 0, // an ordinary flap
      strokeTime: 0.5,
    },
    // Plan (read when a level is created).
    deck: 20, // m, the airglow the bird skims: the top of the Earth's air
    ceiling: 430, // m above the water level, the soft ceiling
    cell: 520, // m, grid cell that may hold one ring, moon, greenhouse or satellite
    ringShare: 0.36, // share of the cells that may hold a garden ring (one in four) that do
    moonShare: 0.5, // ... a small moon
    podShare: 0.2, // ... a greenhouse
    satShare: 0.14, // ... an old satellite
    ringR: 120, // m, a garden ring's radius at its ground
    ringHalf: 26, // m, half its width along the axis
    ringGlass: 21, // m, how far the glass over the garden reaches toward the axis
    moonMin: 34, // m, radius of the smallest moon
    moonMax: 76, // m, of the largest
    gardenMoons: 0.55, // share of the moons with grass, a tree and a cabin
    // The river of ice: chunks drifting along a noise's zero contour, a clear lane between.
    iceScale: 0.0007, // its frequency: a river every ~700 m
    iceLane: 13, // m, half width of the clear lane down its middle
    iceBank: 85, // m from the middle its banks end
    iceCell: 24, // m, grid cell that holds a few chunks
    // Gravity: a moon catches a passing bird into orbit and flings it on (gravity.ts; live).
    catchReach: 2.5, // moon radii from its centre within which it catches
    catchTime: 1.2, // s over which it takes the stick
    orbitAt: 1.26, // moon radii from its centre the orbit runs ...
    orbitClear: 10, // ... and this many m more
    orbitIn: 1.12, // moon radii (and 0.7 of those m) with the stick held in toward it
    orbitEase: 1.3, // 1/s, how fast the orbit draws in to its own height
    orbitLead: 0.7, // s ahead on the orbit the pull aims
    orbitTilt: 0.75, // rad the orbit can tip from level
    orbitTip: 0.7, // rad/s the stick tips it, up or down
    orbitSpeed: 1.25, // times the cruise it circles at to begin with
    orbitGain: 0.12, // ... and this much more each lap
    orbitLaps: 4, // laps after which it lets go by itself (unless the stick holds in)
    pullSpeed: 9, // m/s^2 gained while circling
    breakStick: 0.3, // how far the stick is held away to leave ...
    breakTime: 0.28, // ... and for how many s
    slingFrom: 1, // rad gone round before leaving is a fling
    slingBoost: 8, // m/s of it after half a turn
    slingLaps: 16, // m/s more after all the laps
    wispSpacing: 21, // m between wisps (the usual rhythm at this speed)
    // The Earth and the sky (Planet; live).
    dip: 0.3, // rad the Earth's edge lies below the level horizon
    turnSpeed: 0.0035, // how fast the ground slides by below (planet radii per second)
    stars: 1,
    cities: 1.6, // brightness of the city lights on the night side (over 1: bloom haloes them)
    aurora: 1, // brightness of the aurora, on the Earth's edge and round the bird
    airglow: 0.8, // brightness of the glowing deck
    spin: 0.02, // rad/s a garden ring turns
    windows: 2, // brightness of lit windows and lamps after dark
    dust: 260, // motes drifting round the camera (they show the speed)
    reach: 0.92, // share of the draw distance at which scenery has shrunk away
  },
  // The birds under the sea (player/Bubble.ts, player/LivingLight.ts; live).
  bubble: {
    spring: 150, // 1/s^2, how tightly the bubble round a bird's head keeps its shape
    damp: 5, // 1/s, how soon it stops trembling
    kick: 26, // how hard a stroke of the wings sets it trembling
    markDay: 0.22, // brightness of the glowing marks in full daylight ...
    markDark: 2.1, // ... and in the dark (over 1: bloom haloes them)
    bandSpeed: 1.5, // wing lengths per s a stroke's band of light runs out
  },
  deep: {
    farRes: 10, // ground quads per chunk side beyond lodDistance
    // The bird's flight under water (World.air, on top of its own tuning; live).
    air: {
      speed: -0.08, // cruise ~24 m/s against 26: unhurried
      topSpeed: -0.12,
      turn: 1.08,
      bleed: 1.3, // a stroke's push glides away over about four seconds
      gravity: 0.25, // the water holds it: a climb hardly slows it, a dive hardly speeds it
      climb: 1.9, // ~65 deg nose-up
      dive: 1.35, // ~66 deg nose-down
      ease: 0.86, // the nose and the wings answer softly, as through water
      tempo: 0.62, // long slow strokes, ~0.7 s apart
      lift: 0.45, // ... that push on more than up
      stroke: 9, // m/s each gives along the nose
      strokeTime: 0.6, // s it takes to
    },
    buoyancy: 0.9, // m/s the bird drifts up at with the stick let go
    buoyTop: 26, // m under the surface over which that drift fades out (it never leaps by itself)
    // Currents (currents.ts): streams along the walls and through the arches that carry a bird.
    currentCell: 430, // m, grid cell that may hold one stream along a wall (plan)
    currents: 0.9, // share of the cells that try (plan; many find no wall)
    currentRadius: 6.5, // m, a stream's radius
    currentCatch: 3.5, // m more round it that still catch a bird
    currentAlong: 0.45, // least of the bird's way that must run with it to be caught (a cosine)
    currentTime: 0.9, // s it takes to have the stick
    currentSpeed: 1.35, // times the cruise it carries the bird at ...
    currentGain: 0.4, // ... and this much more after `currentRamp` s
    currentRamp: 5, // s
    currentTop: 54, // m/s, the most (the fastest bird would be flung out of the bends)
    currentPull: 9, // m/s^2 it gathers the bird up at
    currentLead: 1.1, // s ahead on the stream the nose aims at
    currentHold: 1.6, // 1/s it draws the bird in to its middle
    currentWeave: 0.7, // share of its radius the stick moves the bird about in it
    currentBreak: 0.6, // stick against the stream's own steering that asks to leave
    currentBreakTime: 0.35, // s of it that does
    currentView: 420, // m within which streams are drawn (live)
    currentGlow: 0.85, // brightness of their streaks (live)
    // Plan (read when a level is created). Heights in m; the sea's surface is `surface`.
    surface: 240, // the sea's surface: everything below it is water, right down to the floor
    ceiling: 320, // m, the soft ceiling: well over the highest leap
    abyss: 24, // the deep floor
    terrace: 96, // the ledge half way down, where the kelp grows
    reef: 172, // the sunlit reef tops
    scale: 0.00082, // frequency of the noise that lays out reef, terrace and abyss
    lowerWall: [-0.2, -0.09], // noise band of the wall from the abyss up to the terrace
    upperWall: [0.06, 0.17], // ... and of the drop-off from the reef down to the terrace
    cell: 440, // m, grid cell that may hold one landmark (arch, spire, wreck, house, temple, bones)
    landmarks: 0.72, // share of the cells that do
    podCell: 900, // m, grid cell that may hold a pod of whales
    pods: 0.6, // share that do (where the water is deep enough for them)
    jellyCell: 210, // m, grid cell that may hold a bloom of lantern jellyfish
    jellies: 0.4, // share that do
    schoolCell: 125, // m, grid cell that may hold a school of fish
    schools: 0.66,
    // Breaching (breach.ts; live): out through the surface, over in an arc, back in.
    leapGravity: 12, // m/s^2 that brings the leaping bird back down
    leapKick: 1.45, // its climb is worth this much more as it leaves the water ...
    leapMin: 8, // m/s ... and at least this
    leapMax: 24, // m/s ... and at most this
    leapPull: 0.6, // rad, the steepest it noses over by itself
    // Lantern jellyfish: a bird that lands on a bell is tossed up by it, like an updraft.
    bellSpring: 3.2, // m above a bell's rim that counts as landing on it
    whaleSpeed: 7, // m/s a pod swims
    songNear: 260, // m within which a pod's song is heard
    songEvery: 11, // s between its phrases, more or less
    // The light (sea.ts; live).
    fade: 82, // m of water that takes the sunlight down to a third
    dark: 0.13, // the least light down in the abyss (so nothing is ever only black)
    sight: 285, // m, how far one sees through clear water (two thirds gone)
    sightDeep: 215, // ... down in the abyss
    caustics: 0.95, // strength of the rippling light on the reef
    beams: 0.5, // brightness of the sunbeams slanting down
    shine: 2.8, // brightness of the light the bird's own marks throw round it in the dark
    shineReach: 62, // m
    glow: 1.7, // brightness of the living light (over 1: bloom haloes it)
    wake: 34, // m round the bird within which the dark seabed lights up
    motes: 620, // plankton drifting round the camera
    muffle: 0.42, // how far the water muffles the sound (0: not at all)
    windows: 2.2, // brightness of the lit portholes after dark
    reach: 0.74, // share of the draw distance at which scenery has shrunk away
    bubbles: 5, // per s slipping from the bird's bubble of air
  },
  quilt: {
    // Plan (read when a level is created).
    patch: 54, // m, a row of patches (a patch is 1.3 times as long)
    spoolCell: 580, // m, grid cell that may hold one great spool
    spoolAhead: 255, // m from the spawn to the home spool (abeam)
    spoolTop: 38, // m, a spool's height
    villageCell: 560, // m, grid cell that may hold one village
    villages: 0.6, // share of the cells that do (if the land is level enough)
    treeCell: 12.5, // m, scatter grid for trees
    canopy: 8, // m, a wood counts as soft ground this high
    roofs: 8, // m, so do a village's roofs
    // The year round the bird (live): a whole turn of the compass is a whole year.
    spread: 1.5, // how many times faster than the compass the seasons change across the view
    spreadNear: 30, // m from the eye within which all is in the bird's own season ...
    spreadFar: 260, // ... and beyond which the spread is whole
    yearEase: 5, // 1/s the land follows the bird's heading
    // Winding a spool (Winder; live).
    catchAt: 82, // m from a bare spool within which the thread catches
    catchHigh: 74, // m over its foot, the highest it still does
    catchTime: 0.9, // s the thread takes to draw tight
    gaze: 1.35, // how far the camera turns to the spool being wound (1: as to a moon in orbit)
    crownTop: 56, // m over a spool's foot, the soft top of the tree it bursts into
    watch: 5, // s the camera stays on a tree that has just burst
    lap: 0.94, // share of a whole turn that winds it full
    ring: 44, // m, the circle it holds the bird on
    ringLow: 15, // m over the spool's foot, the lowest the bird circles ...
    ringHigh: 40, // ... and the highest
    slipStick: 0.45, // stick held away from the spool beyond this ...
    slipTime: 0.25, // ... for this long (s) lets the thread slip
    toss: 18, // m/s a finished tree throws the bird up ...
    tossTime: 1.9, // s ... for this long
    // Look (live).
    puff: 0.85, // how deep the seams between patches lie
    stitch: 0.8, // how bright the stitches are
    gold: 1.5, // brightness of the gold thread round a finished tree (over 1: bloom haloes it)
    goldReach: 330, // m it runs out over the land
    fuzz: 0.5, // how ragged the edge of a ball of wool is
    lamps: 1, // brightness of windows after dark
    flurry: 1100, // petals, seeds, leaves and snowflakes in the air (scaled by the quality)
    detail: 230, // m within which trees use their finer shapes
    reach: 0.8, // share of the draw distance at which scenery has shrunk away
  },
  hollow: {
    // Plan (read when the level's code loads or a world is built).
    around: 1600, // m once round the valley on the ground (so it is ~255 m from the land to the axis)
    core: 72, // m from the axis within which the bird flies free of any one ground
    pearlFirst: 640, // m ahead of the spawn to the first pearl ...
    pearlEvery: 430, // ... and between them along the axis
    pearl: 17, // m, a pearl's radius
    hoopEvery: 860, // m between the rivers that run right round the valley
    // Falling up (live).
    over: 14, // m past the axis at which the world turns over
    overAt: 1.75, // rad round the axis from straight down that also asks
    lightFrom: 8, // m up from which the bird grows lighter ...
    light: 0.8, // ... and the share of its weight gone by the middle
    lightClimb: 0.62, // how much steeper it climbs there
    lightLift: 1.9, // how much more its wings lift there
    lightSpeed: 0.22, // how much faster it is there
    lightMagnet: 1.1, // how much further off the wisps come to it there
    align: 0.75, // how firmly the middle turns the bird along the valley (0: not at all)
    // The land after a pearl's rain (live).
    bloomDelay: 0.9, // s the rain takes to reach the ground
    bloomTime: 8, // s the colour takes to run out along the valley
    bloomReach: 360, // m it runs either way ...
    bloomOn: 210, // ... of a place this far on, the way the bird was going
    rainOn: 110, // m on that the middle of the rain comes down
    hoopOn: 330, // m on that the rainbow stands
    hoopTime: 42, // s the rainbow lasts
    hoopLight: 0.5, // how bright it is
    rain: 1, // how thick the rain falls
    // Look (live).
    bendNear: 42, // m from the eye within which nothing is bent ...
    bendFar: 160, // ... and beyond which all is
    hazeNear: 0.3, // share of the reach at which the haze begins
    reach: 1420, // m to which the valley is drawn, whatever the quality: the land overhead is the point
    buildMs: 1.6, // ms a frame the land ahead is worked on
    lamps: 1.15, // brightness of windows after dark
    thread: 1, // brightness of the thread the pearls hang on
  },
  gates: {
    // Plan (read when a level is created).
    cell: 470, // m, grid cell that may hold a ring, or a row of them
    share: 0.86, // share of the cells that do
    flat: 0.14, // share of those that lie flat in the air instead
    row: 0.13, // share that are three in a row
    rowGap: 130, // m between the rings of a row
    radius: 27, // m, the smallest opening of a standing ring ...
    radiusMore: 7, // ... and the most chance adds to it
    homeRadius: 34, // m, the four rings ahead of the spawn
    homeFirst: 215, // m to the first of them ...
    homeGap: 205, // ... and between them
    great: 92, // m, the Great Ring's opening
    villageCell: 540, // m, grid cell that may hold one village
    villages: 0.62, // share of the cells that do (if the land is level enough)
    treeCell: 13, // m, scatter grid for trees
    canopy: [8, 9, 17, 9], // m, a wood counts as soft ground this high, by world
    roofs: 9, // m, so do a village's roofs
    // Going through (live).
    rim: 4, // m either side of a ring's stone the bird is kept from
    rimAt: 46, // m from a ring's plane from which it is eased to one side or the other
    rimPush: 9, // m/s it is eased at, at most
    lightEase: 3.2, // 1/s the light on the bird turns to the new world's
    push: 0.75, // how strong the burst of light is as a world opens
    round: 4, // rings through the same way that make a round of all four worlds
    // The worlds' air (live).
    glowWeight: 0.62, // share of its weight the bird keeps among the mushrooms
    glowLift: 1.35, // how much more its wings lift there
    frostBleed: 0.6, // how fast speed bleeds off in the cold, thin air (1: as elsewhere)
    tideSpeed: 0.06, // how much faster the bird is over the sea
    // Look (live).
    show: 0.84, // share of the draw distance within which a ring stands open to the eye
    hazeNear: 0.2, // share of the draw distance at which the haze begins
    film: 1, // brightness of the light round a ring's inner edge
    motes: 1000, // petals, spray, spores and snowflakes in the air (scaled by the quality)
    detail: 175, // m within which trees use their finer shapes
    reach: 0.7, // share of the draw distance at which scenery has shrunk away
    lamps: 1, // brightness of windows after dark
    tide: 0.5, // how clear the sea is over the sunken land
    weaverEvery: 19, // s a ribbon fish takes once through its ring and round it
  },
  paper: {
    // Plan (read when a level is created).
    fold: 23, // m between the folds of the land (its facets' size)
    foldJitter: 0.23, // share of that a fold's corners stray
    chunk: 9, // folds per side of a streamed piece of land
    flowerCell: 560, // m, grid cell that may hold one sleeping flower
    flowerAhead: 300, // m from the spawn to the home flower
    stem: 25, // m, a flower's stem
    villageCell: 540, // m, grid cell that may hold one village of paper houses
    villages: 0.62, // share of the cells that do (if the land is level enough)
    treeCell: 11.5, // m, scatter grid for trees
    canopy: 8, // m, a grove counts as soft ground this high
    roofs: 9, // m, so do a village's roofs
    // Paint (PaintMap; live but for the first two).
    cells: 256, // cells per side of the painted window the shaders see (a power of two)
    cell: 8, // m, a cell of paint
    brush: 37, // m, the least radius of the colour that comes off the bird's wings ...
    brushHigh: 0.4, // ... and this much more per m of height
    brushMax: 88, // m, the most
    brushRate: 3.4, // 1/s the colour comes up under the bird
    drops: 7, // drops of paint a flap throws ahead
    dropReach: 21, // m, the blot a drop makes where it lands
    rollDrops: 26, // drops a roll flings out to both sides
    splash: 185, // m, the most a dive's pull-out splashes
    wispReach: 27, // m, the blot a gathered wisp makes
    // Flowers leave land between them for the bird to paint: each kind has a mark of its own.
    wave: 265, // m a lotus's bloom runs out over the land ...
    waveTime: 4.6, // s ... in this long
    core: 125, // m, the pool of colour under a lily, a poppy or a bellflower
    rays: 11, // rays of a sunflower's mark ...
    rayReach: 400, // m ... and how far they reach
    rippleReach: 350, // m the last of a cornflower's rings runs out to
    vines: 7, // shoots a lily sends down the valleys ...
    vineTime: 6.5, // s ... that run for this long
    vineSpeed: 82, // m/s ... at this pace to begin with
    vineWidth: 25, // m, half the width of one at its root
    vineLeaf: 27, // m, its leaves
    fallPetals: 30, // petals a poppy sheds ...
    fallReach: 350, // m ... as far as this
    fallBlot: 36, // m of land each colours
    spiral: 285, // m a bellflower's cranes wind out to ...
    spiralTime: 11, // s ... in this long
    spiralTurn: 1.3, // rad ... turning this far as they go
    spiralWidth: 27, // m, half the width of the colour under each
    waveBand: 46, // m over which it comes up behind the front
    // A flower opening (Flowers).
    wake: 105, // m off, a sleeping flower begins to open
    wakeHigh: 95, // m over its heart, the highest a passing bird still wakes it
    openTime: 2.1, // s its petals take
    burstAt: 0.72, // share of the way open at which its colour bursts out (if the bird is there)
    burstNear: 34, // m, how near the bird must come for the burst; or the petals open fully
    toss: 17, // m/s the burst throws the bird up ...
    tossTime: 1.7, // s ... for this long
    // Look (live).
    tint: 1, // how strong the colours are
    glow: 0.32, // how much painted land shines by itself after dark
    front: 1.5, // brightness of the wave's running edge
    bare: 0.25, // how much white paper lights the shaded folds of white paper round it
    crease: 0.07, // how much a fold shows as a line
    clouds: 34, // paper clouds on their threads (scaled by the quality's particles)
    lamps: 1, // brightness of windows and hearts after dark
    petals: 260, // paper petals thrown up by a burst (scaled by the quality's particles)
    detail: 300, // m within which trees use their finer folds
    reach: 0.74, // share of the draw distance at which trees and houses have shrunk away
  },
  maple: {
    // Plan (read when a level is created).
    riverScale: 0.0007, // frequency of the river noise: a valley every ~800 m
    riverMin: 15, // m, half width of the narrowest reaches
    riverMax: 27, // m, half width of the broadest
    valley: 160, // m from the water over which the mountains rise (varies 0.7-1.5x)
    mountain: 185, // m, the tallest ranges (they vary from a third of this to all of it)
    mountainScale: 0.0017, // frequency of the mountain noise
    lakeRadius: 165, // m, the home lake's radius (stretched 1.3x along the river)
    lakeAhead: 340, // m down the river from the spawn to the lake's centre
    islandRadius: 30, // m, the pavilion's island
    canopy: 12, // m, the forest counts as soft ground this high
    roofs: 10, // m, temple and farm roofs count as soft ground this high
    road: 9, // m from the waterline to the road along each bank
    roadWidth: 2.2, // m, half width of the river road
    pathWidth: 2.8, // m, half width of the stone path under a gate tunnel
    village: 0.16, // share of the valley floor that is farmland with houses
    bridgeCell: 560, // m, grid cell that may hold one bridge over the river
    bridgeChance: 0.5, // share of the cells that try
    bridgeMaxHalf: 26, // m, only reaches narrower than this (half width) are bridged
    bridgeRise: 6.5, // m, the arched deck's crown above the water
    bridgeWidth: 4.6, // m, deck width
    bridgeEase: 16, // m along the river over which the flight floor ramps up over a bridge
    templeCell: 620, // m, grid cell that may hold one temple
    templeChance: 0.6, // share of the cells with a temple
    templePad: 34, // m, radius of the levelled ground a temple stands on
    gateCell: 560, // m, grid cell that may hold one tunnel of gates up a mountain
    gateChance: 0.8, // share of the cells that try
    gateSpacing: 8, // m between gates along a tunnel
    gateMin: 16, // gates a tunnel needs at least (shorter climbs are dropped)
    gateMax: 34, // gates at most (the ribbon up them must fit the wisp pool whole)
    gateGrade: 0.2, // the tunnel climbs at most this steeply (rise per metre)
    gateHalf: 4.6, // m from the path to each post (the tunnel's half width)
    gateHeight: 10.5, // m, top of a gate's upper beam over the path
    gateClear: 6, // m over the path the tunnel ribbon flies
    // Atmosphere and life.
    mist: 0.4, // valley haze at dawn; it thins by midday and gathers again at dusk
    mistTop: 40, // m, the haze lies below this
    mistFar: 0.3, // distance haze: the ranges fade in layers
    ridgeDistance: 2400, // m, how far the painted ranges on the horizon pretend to be
    leaves: 900, // falling leaves round the bird (scaled by the quality's particles)
    leafRange: 70, // m, the box of falling leaves round the camera
    leafFall: 1.3, // m/s a leaf falls
    leafSize: 0.42, // m
    lakeLanterns: 90, // floating lanterns on the home lake at dusk
    lanterns: 1, // brightness of lanterns after dark
    life: 0.12, // chance a 24 m cell of farmland has a heron, a deer or a farmer in it
    // Things that move.
    crows: 5, // crows wheeling round each pagoda (and a few over the farms)
    lakeBoats: 4, // boats poled in slow circles on the home lake
    riverBoats: 0.35, // chance a 200 m reach of river carries a boat poled up and down it
    boatReach: 45, // m a river boat travels either way along its reach
    smokeRise: 1.1, // m/s smoke rises from farm roofs and the temples' incense
    geese: 9, // flocks of wild geese crossing high over the valley in V lines
    geeseHeight: 200, // m, the flocks fly about this high (+- 30 m)
    geeseSpeed: 15, // m/s
    dragonflies: 220, // red dragonflies hovering low near the bird (scaled like the leaves)
    // Towns: a street of low wooden townhouses along a river (and one on the home lake's shore).
    townCell: 700, // m, grid cell that may hold one town
    townChance: 0.75, // share of the cells that try
    townStreet: 34, // m from the river's bank to a town's street
    townRoof: 8.5, // m, a town's roofs count as soft ground this high (the street stays open)
    paddyCell: 22, // m, the hamlets' rice fields are cut on this grid
  },
  flow: {
    gain: 0.03, // flow per pickup
    chainBonus: 0.003, // extra flow per link in the current chain (capped)
    chainWindow: 2.6, // s between pickups that still counts as a chain
    grace: 2.0, // s after a pickup before flow starts draining
    decay: 0.05, // flow lost per second while draining (full meter drains in ~20 s)
    basePoints: 10,
    flowMultiplier: 4, // full flow = 5x points
    wispsPerLantern: 24,
    trickGain: 0.06, // flow per landed trick (before the variety and size multipliers)
    trickPoints: 4, // points per trick, in basePoints
    trickRepeat: 0.5, // multiplier for repeating the last trick (rolls either way count as one)
    trickVariety: 1.3, // multiplier for a trick unlike the last two
  },
  journey: {
    // Light: the lifetime total that opens the journey's unlocks. It ignores flow on purpose:
    // the score is the skill number, light is time well spent, so a relaxed flight earns its wisps.
    wisp: 1, // light per wisp
    lantern: 10, // light per lantern reached (a lantern lighting by itself gives none)
    trick: 2, // light per landed trick
    bankEvery: 10, // s between saves in flight (pausing and leaving the page save too)
  },
  analytics: {
    // Anonymous play stats (core/Analytics.ts): a flight sends about ten events.
    flushEvery: 30, // s between sends while the page is open
    batch: 40, // events per send (a beacon must stay well under 64 KB)
    queueMax: 400, // events kept while offline; the oldest are dropped past this
  },
  discoveries: {
    every: 0.1, // s between looks for a level's hidden finds (their tests query the layout)
    night: 0.6, // sky stars (0..1) from which a night-only find can be made
    light: 25, // journey light a find gives
    flash: 0.3, // screen flash on a find (a lantern lighting is 0.6)
  },
  destinations: {
    // Each flight is a journey: a beacon marks a landmark far ahead, the wisps lean toward it,
    // and reaching it ends the journey (light, a chord, a line on the Rest card), then the next
    // beacon rises. No clock and nothing to fail: see DESIGN's Destinations.
    firstDelay: 4, // s into a flight before the first beacon rises (after "Follow the wisps")
    nextDelay: 7, // s after an arrival before the next beacon rises (time to enjoy it)
    retry: 5, // s before asking again when no destination could be found from here
    stray: 5200, // m from the beacon beyond which a new, nearer one is chosen
    firstRoute: 1000, // m along the way, at least, to the flight's first destination (~40 s)
    minRoute: 1600, // m along the way, at least, to every later one (about a minute)
    maxRoute: 4600, // m along the way searched for one (ahead only; none in reach: ask again later)
    light: 40, // journey light for reaching a destination (a lantern gives 10)
    reach: 18, // m from the beacon's axis that counts as flying through its light (it is ~9-16 wide)
    dimFrom: 700, // m off, a dimmed beacon (Destination.beacon) starts to dim
    dimTo: 300, // m off, it is down to its own brightness
    reachBelow: 15, // m below the beacon's foot that still counts (skimming its foot)
    flash: 0.7, // screen flash on arrival
    boost: 8, // m/s forward surge on arrival
    lift: 5, // m/s upward lift on arrival
    beamHeight: 900, // m, the beacon's column of light
    beamRadius: 9, // m, its radius at the foot (it widens upward)
    beamFar: 0.85, // share of the camera's far plane at which farther beacons are drawn, scaled
    beamWiden: 700, // m from the camera beyond which the beam widens, so it stays readable far off
    beamNear: 70, // m from its axis inside which the beam fades (to a quarter), so it never floods the screen
    // The way-finding glow: a warm light on the screen's edge toward a beacon out of view.
    hintDelay: 0.8, // s out of view before it shows (a turn that sweeps past it never lights it)
    hintKeep: 0.8, // share of the half-view the beacon must come back inside before it hides
    hintGlowMin: 0.2, // the edge glow's brightness just off-screen (1 with the beacon straight behind)
    hintGlowRate: 2.5, // 1/s the glow follows a turn
    hintNear: 60, // m from the beacon within which it never shows (it is right there)
    hintFadeIn: 1.6, // 1/s
    hintFadeOut: 3, // 1/s
  },
  flock: {
    // Each destination's stray, perched on its lit cairn, joins the flock on arrival. The flock
    // is kept for good and flies with the bird in every level (DESIGN: The flock).
    visible: 12, // most birds flown with at once (more are kept and counted)
    keep: 400, // most birds the save keeps
    aheadMin: 4.5, // m ahead of the bird, nearest slot
    aheadMax: 15, // m ahead, farthest slot (farther, they shrink to specks on a phone)
    sideMin: 1.4, // m either side at the bird
    sideGrow: 0.34, // m more either side per metre ahead (the camera's view widens with distance)
    upMid: -0.2, // m above the bird, on average (a little below: the camera, 1.5 m up, sees their backs)
    upSpread: 2, // m up or down from that
    drift: 1.1, // m each slot wanders, slowly
    stiffness: 2.2, // rad/s of the springs that keep birds in place (they settle in ~2 s)
    stiffnessVar: 0.35, // share by which each bird's spring differs (they never move as one)
    scale: 0.78, // size of a flock bird (its geometry spans 2.3 m: ~1.8 m wingspan)
    clearance: 1.6, // m every bird keeps from the ground and from rock
    flapAfter: 0.7, // s the flock flaps after the bird flaps (each a little late)
    joinFlap: 2.2, // s a bird that just joined flaps as it climbs to its place
    cairnLight: 1.4, // brightness of the cairn's lantern by day (night adds `cairnNight`)
    cairnNight: 1.8,
  },
  hints: {
    // First-flight lessons, each learned by doing it once (saved), so a returning player is
    // never taught again. Steering first: it is the one thing a newcomer must know.
    steerAt: 3.4, // s into a flight before "how to steer" (once "Follow the wisps" has faded)
    steerInput: 0.25, // steering stick magnitude (|x| + |y|) that counts as steering
    steerLearned: 0.8, // s of steering that teaches it (a brush of the screen doesn't)
    boostAt: 9, // s into a flight before "how to boost", only once steering is known
    boostGap: 4, // s after steering was learned before the boost hint (one lesson at a time)
    trickAt: 18, // s into a flight before a trick is taught (core/Lessons), at most one a flight
    trickRoom: 15, // m over what a dive-bomb needs before it is taught, so trying it at once works
  },
  unlocks: {
    // Light at which each journey milestone opens (~300 light for a 6-minute flight, beacons
    // included). A bird joins the track only once it can be flown: see DESIGN.
    emberTrail: 120,
    city: 300,
    swallow: 480, // the first new way to fly comes early, about flight 2
    karst: 750,
    duskRosePlumage: 950,
    jadeMistTrail: 1100,
    fjord: 1250,
    frostPlumage: 1500,
    crane: 1650, // the second new bird, about flight 6
    jerusalem: 1800,
    // The late track: levels 250 apart, most of a flight, so each of the last worlds gets its own
    // Rest card instead of several arriving together. A new level goes in before the Phoenix, and
    // moves the Phoenix on by as much.
    auroraTrail: 2050,
    falcon: 2175, // dive-bomb specialist, just before Red Canyons
    canyon: 2300,
    gildedPlumage: 2550,
    peaks: 2800,
    kingfisher: 2925, // cloud & water plunger, between Sea of Clouds and Coral Atolls
    atoll: 3050,
    ringmoon: 3300,
    owl: 3425, // calm silent night-glider
    maple: 3550,
    salt: 3800,
    kestrel: 3925, // hoverer & vertical climber
    dunes: 4050,
    coast: 4300,
    ivy: 4550,
    glacier: 4800,
    bayou: 5050,
    orbit: 5300,
    deep: 5550,
    paper: 5800,
    quilt: 6050,
    hollow: 6300,
    gates: 6550, // the newest level, just before the final bird
    phoenix: 6800, // the final bird, the end of the track (later birds go before it)
  },
  aviary: {
    trailPreview: 0.6, // lowest wingtip-trail opacity while the Aviary is open (the bot glides lazily)
  },
  lantern: {
    // A lit lantern is a destination: fly through its column of light to reach it.
    reachRadius: 16, // m from the column's axis that counts (generous: the beam itself is narrower)
    reachBelow: 12, // m below the orb that still counts, so skimming its foot works too
    points: 20, // bonus for reaching one, in basePoints, at the full flow it refills
    boost: 9, // m/s forward surge on reaching one
    lift: 6, // m/s upward lift on reaching one
    guide: 400, // m within which the autopilot heads for a lantern still to reach
    // Each lantern holds a note (world/LanternNotes), shown as the bird flies through it.
    noteGap: 30, // notes shown before one may come back (across flights)
    noteRare: 0.5, // weight of a note from another bird (the others weigh 1)
    noteSeconds: 5.5, // s a note stays on screen (two lines take a moment to read)
  },
  wisps: {
    max: 56,
    keepAhead: 26, // spawn new patterns while fewer upcoming wisps than this
    spacing: 15, // m between wisps (~0.6 s at cruise: a gentle rhythm)
    gap: 55, // m between patterns
    collectRadius: 3.6,
    magnetRadius: 11,
    magnetSpeed: 26,
    cruiseClearance: 22, // preferred path height above ground
    minClearance: 7,
    maxClearance: 240, // highest the path rides above ground (after updrafts, climbs, or a high anchor)
    glideSink: 1.5, // m per wisp the path sinks back toward cruiseClearance: a long, gentle glide down
    maxRise: 6, // m per wisp the path may climb, so it never asks for more than a flapping bird can do
    climbGain: 35, // m of extra height a 'climb' pattern adds to the path
    goalTurn: 0.6, // rad a generic pattern turns toward a journey's destination, at most
    goalLineUp: 260, // m from a journey's beacon within which every planner flies straight through it
    goalComeBack: 250, // m past a beacon (no wisp through its light) beyond which the ribbon turns back
    updraftLead: 16, // most wisps the ribbon takes to curve onto a thermal before its launch
    updraftTurn: 0.12, // rad per wisp it turns doing so (a ~125 m radius: easy to follow)
    reanchorHeight: 150, // m between the path and the player before the path restarts at the player
  },
  thermals: {
    // Updrafts: flying into a column launches the bird. The surge is a push of `surge` m/s^2
    // over `surgeTime` s (swelling in, easing out), so with liftDecay it climbs ~55 m in about
    // three seconds whichever way it crosses; the Crane's 1.8x goes far higher.
    chance: 0.4, // share of grid cells holding a column (one comes by every half minute or so)
    cell: 420, // m, the placement grid
    radius: 24, // m, the narrowest column
    radiusJitter: 10, // m added at random
    maxBase: 70, // m, columns only rise from ground lower than this (valleys, meadows, water)
    height: 150, // m above ground the column reaches: enter below its top to be launched
    surge: 70, // m/s^2 at the height of the push
    surgeTime: 1.8, // s the push lasts
    boost: 7, // m/s of speed as the updraft catches the bird
    cooldown: 3, // s before another updraft can catch it (no stutter at a column's rim)
  },
  bird: {
    // Visual wingbeats only: the flight model is untouched, so the bird's own beats are cosmetic.
    flapPeriod: 0.42, // s, one full down-up stroke for a player flap
    climbBeatPeriod: 0.4, // s per stroke while climbing: matches climbBeatInterval, strokes run back to back
    climbAmplitude: 0.75, // fraction of a full flap stroke
    idleBeatPeriod: 0.34, // s per stroke of the bird's own occasional wingbeats
    idleAmplitude: 0.55, // fraction of a full flap stroke
    idleBeatsMin: 2, // beats per burst
    idleBeatsMax: 4,
    idleGapMin: 1.4, // s of glide between bursts when slow or climbing
    idleGapMax: 6, // s of glide between bursts in fast level flight
    blendRate: 10, // 1/s, how fast the wings ease into and out of a beat
  },
  species: {
    // Each bird's flight as multipliers on `flight` and `tricks` (see FlightTuning), plus its
    // chase distance and wingbeat tempo. The Tern is the model itself: every factor 1, every
    // addition 0. Keep turning circle (speed / turn) near 1 so every bird can fly the wisp ribbons.
    tern: {
      turn: 1,
      flapLift: 1,
      flapCooldown: 1,
      bleed: 1,
      rollHop: 1,
      rollBoost: 0,
      rollLift: 0,
      waterSkim: 0,
      waterBounce: 1,
      thermal: 1,
      diveGravity: 1,
      diveExtraSpeed: 1,
      pullPitch: 1,
      cloudHold: 1,
      cloudDepth: 1,
      cloudDrag: 1,
      emergeBoost: 0,
      climbBeat: 1,
      magnet: 1,
      flowGrace: 1,
      speed: 1, // cruise and minimum speed
      topSpeed: 1,
      embers: 0, // embers shed per second
      camera: 1, // chase distance
      beat: 1, // wingbeat period
    },
    swallow: {
      // Quick and darting: turns sharper and flaps more often, but each flap lifts less and dive
      // speed bleeds away sooner. Its roll is a dart, and skimming water speeds it up.
      turn: 1.2,
      flapLift: 0.9,
      flapCooldown: 0.85,
      bleed: 1.15,
      rollHop: 2.4, // a dart covers ~12 m sideways per turn (the Tern's roll ~5 m)
      rollBoost: 4, // m/s as it darts
      rollLift: 0,
      waterSkim: 8, // m/s^2 low over water (settles near 50 m/s on a long skim)
      waterBounce: 1,
      thermal: 1,
      diveGravity: 1,
      diveExtraSpeed: 1,
      pullPitch: 1,
      cloudHold: 1,
      cloudDepth: 1,
      cloudDrag: 1,
      emergeBoost: 0,
      climbBeat: 1,
      magnet: 1,
      flowGrace: 1,
      speed: 1,
      topSpeed: 1,
      embers: 0,
      camera: 0.9, // a smaller bird: the camera sits a little closer
      beat: 0.78, // quicker, shallower-feeling strokes
    },
    crane: {
      // Slow and stately: wide, lazy turns and fewer, stronger flaps; dive speed carries far.
      // It rides thermals: a column lifts it far faster than the others.
      turn: 0.85,
      flapLift: 1.15,
      flapCooldown: 1.2,
      bleed: 0.8,
      rollHop: 1,
      rollBoost: 0,
      rollLift: 0,
      waterSkim: 0,
      waterBounce: 1,
      thermal: 1.8,
      diveGravity: 1,
      diveExtraSpeed: 1,
      pullPitch: 1,
      cloudHold: 1,
      cloudDepth: 1,
      cloudDrag: 1,
      emergeBoost: 0,
      climbBeat: 1,
      magnet: 1,
      flowGrace: 1,
      speed: 1,
      topSpeed: 1,
      embers: 0,
      camera: 1.12, // a big bird: the camera sits a little farther back
      beat: 1.35, // slow, deep strokes
    },
    falcon: {
      // Dive-bomb specialist: accelerates harder nose-down, stoops well past normal top speed,
      // and pulls out firmly into a long zoom climb; weaker flaps trade steady climbing for dives.
      turn: 1.05,
      flapLift: 0.88,
      flapCooldown: 1.1,
      bleed: 0.85,
      rollHop: 1,
      rollBoost: 0,
      rollLift: 0,
      waterSkim: 0,
      waterBounce: 1,
      thermal: 1,
      diveGravity: 1.55,
      diveExtraSpeed: 1.8,
      pullPitch: 1.45,
      cloudHold: 1,
      cloudDepth: 1,
      cloudDrag: 1,
      emergeBoost: 0,
      climbBeat: 1,
      magnet: 1,
      flowGrace: 1,
      speed: 1.1,
      topSpeed: 1.12,
      embers: 0,
      camera: 0.98,
      beat: 0.9,
    },
    kingfisher: {
      // Cloud and deep-water plunger: stays under twice as long, glides deeper with less drag,
      // bursts out with speed and a modest pop, and rebounds punchier off regular water.
      turn: 1.1,
      flapLift: 0.95,
      flapCooldown: 0.9,
      bleed: 1.1,
      rollHop: 1,
      rollBoost: 0,
      rollLift: 0,
      waterSkim: 0,
      waterBounce: 1.35,
      thermal: 1,
      diveGravity: 1,
      diveExtraSpeed: 1,
      pullPitch: 1,
      cloudHold: 2.0,
      cloudDepth: 1.45,
      cloudDrag: 0.65,
      emergeBoost: 10,
      climbBeat: 1,
      magnet: 1,
      flowGrace: 1,
      speed: 1,
      topSpeed: 1,
      embers: 0,
      camera: 0.9,
      beat: 0.72,
    },
    owl: {
      // Calm, slow, silent night-glider: relaxed cruise, tight turning circle, wider wisp reach
      // and longer flow grace so unhurried flights stay in rhythm.
      turn: 0.95,
      flapLift: 1.05,
      flapCooldown: 1.05,
      bleed: 0.9,
      rollHop: 1,
      rollBoost: 0,
      rollLift: 0,
      waterSkim: 0,
      waterBounce: 1,
      thermal: 1,
      diveGravity: 1,
      diveExtraSpeed: 1,
      pullPitch: 1,
      cloudHold: 1,
      cloudDepth: 1,
      cloudDrag: 1,
      emergeBoost: 0,
      climbBeat: 1,
      magnet: 1.5,
      flowGrace: 1.6,
      speed: 0.84, // relaxed cruise ~22 m/s
      topSpeed: 0.9,
      embers: 0,
      camera: 1.02,
      beat: 1.25,
    },
    kestrel: {
      // Hoverer and vertical climber: rapid crisp flaps, stronger climb wingbeats, and tight
      // barrel rolls that corkscrew upward.
      turn: 1.22,
      flapLift: 1.05,
      flapCooldown: 0.68,
      bleed: 1.1,
      rollHop: 0.6,
      rollBoost: 0,
      rollLift: 12,
      waterSkim: 0,
      waterBounce: 1,
      thermal: 1,
      diveGravity: 1,
      diveExtraSpeed: 1,
      pullPitch: 1,
      cloudHold: 1,
      cloudDepth: 1,
      cloudDrag: 1,
      emergeBoost: 0,
      climbBeat: 1.35,
      magnet: 1,
      flowGrace: 1,
      speed: 0.96,
      topSpeed: 0.96,
      embers: 0,
      camera: 0.88,
      beat: 0.62,
    },
    phoenix: {
      // The last bird: blazing fast. It cruises at 1.6x everyone's speed; it turns 1.45x as fast
      // so its turning circle stays near the Tern's and the wisp ribbons stay in reach. It sheds
      // embers as it flies.
      turn: 1.45,
      flapLift: 1.1,
      flapCooldown: 1,
      bleed: 1,
      rollHop: 1.5,
      rollBoost: 0,
      rollLift: 0,
      waterSkim: 0,
      waterBounce: 1,
      thermal: 1,
      diveGravity: 1,
      diveExtraSpeed: 1,
      pullPitch: 1,
      cloudHold: 1,
      cloudDepth: 1,
      cloudDrag: 1,
      emergeBoost: 0,
      climbBeat: 1,
      magnet: 1,
      flowGrace: 1,
      speed: 1.6, // cruise ~42 m/s against 26
      topSpeed: 1.3, // ~88 m/s flat out
      embers: 40,
      emberCarry: 0.9, // share of the bird's velocity an ember leaves with (its wake trails gently)
      camera: 1.05,
      beat: 0.9,
    },
  },
  render: {
    // Overwritten by the quality preset (see Quality.ts); exposed here for live tuning.
    drawDistance: 1100,
    treeDistance: 800,
    treeDetail: 280, // m, trees nearer than this use their detailed shapes
    treeFar: 470, // m, trees beyond this use their distant shapes, if the level has them (0 = never)
    shadows: 1, // 1 = sun shadow map near the bird (on levels with a shadow strength)
    contactShadows: 1, // 1 = soft contact shadows under trees and props
    cloudShadows: 1, // multiplier on each level's drifting cloud shadows (0 = off)
    lightShafts: 1, // multiplier on each level's light shafts (0 = off)
    coverDistance: 80, // m, ground cover (grass, flowers) is drawn within this (0 = off)
    coverDensity: 1, // 0..1 share of the ground-cover tufts kept
    propDistance: 650, // m, a lived-in level's buildings, rocks and bushes are drawn within this
    smallPropDistance: 320, // m, walls, fences, animals, rooftop clutter, flocks (0 = none)
    propDetail: 160, // m, bushes, rocks and domes nearer than this use their detailed shapes
    heroDetail: 260, // m, hero landmarks (karst pillars) whose flank is nearer use their finest mesh
    rockDetail: 1, // 1 = the karst rock shader's flutes and streaks (a recompile when it changes)
    hoodooDetail: 320, // m, Red Canyons' hoodoos nearer than this use their smooth 12-sided shape
    mirror: 0.45, // share of the drawing buffer's resolution a level's mirror (Salt Mirror) renders at
    mirrorFloor: 0.3, // m over the water below which nothing is reflected (a hand-high crust's slivers)
    fogStart: 0.25, // fraction of draw distance where fog begins
    bloomStrength: 0.35,
    bloomRadius: 0.6,
    bloomThreshold: 0.92,
    grain: 0.05,
    vignette: 0.32,
    saturation: 1.08,
    clouds: 46,
  },
};

export type ConfigType = typeof Config;

export type QualityLevel = 'low' | 'medium' | 'high';

/** Presets: draw distance, density and post costs. Applied over Config.render. */
export const QUALITY: Record<
  QualityLevel,
  {
    drawDistance: number;
    treeDistance: number;
    treeDetail: number;
    treeFar: number;
    shadows: number;
    contactShadows: number;
    cloudShadows: number;
    lightShafts: number;
    coverDistance: number;
    coverDensity: number;
    propDistance: number;
    smallPropDistance: number;
    propDetail: number;
    heroDetail: number;
    hoodooDetail: number;
    rockDetail: number;
    mirror: number;
    clouds: number;
    bloom: boolean;
    maxPixelRatio: number;
    particles: number;
  }
> = {
  low: {
    drawDistance: 650,
    treeDistance: 420,
    treeDetail: 0,
    treeFar: 0,
    shadows: 0,
    contactShadows: 0,
    cloudShadows: 0,
    lightShafts: 0,
    coverDistance: 0,
    coverDensity: 0,
    propDistance: 280,
    smallPropDistance: 0,
    propDetail: 0,
    heroDetail: 0,
    hoodooDetail: 0,
    rockDetail: 0,
    mirror: 0.3,
    clouds: 22,
    bloom: false,
    maxPixelRatio: 1,
    particles: 0.4,
  },
  medium: {
    drawDistance: 900,
    treeDistance: 620,
    treeDetail: 200,
    treeFar: 330,
    shadows: 0,
    contactShadows: 1,
    cloudShadows: 1,
    lightShafts: 0,
    coverDistance: 60,
    coverDensity: 0.6,
    propDistance: 480,
    smallPropDistance: 200,
    propDetail: 110,
    heroDetail: 120,
    rockDetail: 1,
    hoodooDetail: 220,
    mirror: 0.38,
    clouds: 34,
    bloom: true,
    maxPixelRatio: 1.5,
    particles: 0.7,
  },
  high: {
    drawDistance: 1150,
    treeDistance: 820,
    treeDetail: 280,
    treeFar: 470,
    shadows: 1,
    contactShadows: 1,
    cloudShadows: 1,
    lightShafts: 1,
    coverDistance: 80,
    coverDensity: 1,
    propDistance: 650,
    smallPropDistance: 320,
    propDetail: 160,
    heroDetail: 260,
    rockDetail: 1,
    hoodooDetail: 320,
    mirror: 0.45,
    clouds: 46,
    bloom: true,
    maxPixelRatio: 2,
    particles: 1,
  },
};
