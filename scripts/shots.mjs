// README screenshots: node scripts/shots.mjs [baseUrl] [outDir] [namePrefix]
// Needs a running server (`npm run dev` or `npm run preview`). Writes JPEGs.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? 'docs/screenshots';
// Only the shots whose names start with this (say one level's, after adding it).
const only = process.argv[4] ?? '';
mkdirSync(out, { recursive: true });

// Unpainted Valley's flowers round the start.
const PAPER_ROUND = [
  [0, 0],
  [0, 1],
  [1, 0],
  [-1, 0],
  [1, 1],
  [-1, 1],
];

const shots = [
  { name: 'title', query: '?time=0.06', wait: 3500 },
  { name: 'day', query: '?autopilot&time=0.3', wait: 7000 },
  { name: 'golden', query: '?autopilot&time=0.52&seed=7', wait: 7000 },
  { name: 'dusk', query: '?autopilot&time=0.7', wait: 7000 },
  { name: 'twilight', query: '?autopilot&time=0.9&seed=21', wait: 7000 },
  {
    name: 'mobile',
    query: '?autopilot&time=0.4',
    wait: 6000,
    viewport: { width: 390, height: 844 },
    mobile: true,
  },
  // Neon Bay (default seed). `place` parks the bird at a viewpoint and freezes the frame.
  { name: 'city-title', query: '?level=city', wait: 4500 },
  {
    name: 'city-canyon',
    query: '?level=city&autopilot',
    wait: 3000,
    place: { x: 0, y: 24, z: -150, yaw: Math.PI, phase: 0.68 },
  },
  {
    name: 'city-night',
    query: '?level=city&autopilot',
    wait: 3000,
    place: { x: 0, y: 30, z: -100, yaw: Math.PI, phase: 0.86 },
  },
  {
    name: 'city-temple',
    query: '?level=city&autopilot',
    wait: 3000,
    place: { x: -370, y: 38, z: 20, yaw: -2.36, pitch: -0.3, phase: 0.6 },
  },
  {
    name: 'city-tower',
    query: '?level=city&autopilot',
    wait: 3000,
    place: { x: 600, y: 70, z: -380, yaw: 2.5, pitch: 0.15, phase: 0.72 },
  },
  {
    name: 'city-expressway',
    query: '?level=city&autopilot',
    wait: 3000,
    place: { x: -475, y: 10, z: -200, yaw: Math.PI, phase: 0.7 },
  },
  // Jade River (default seed).
  { name: 'karst-title', query: '?level=karst', wait: 4500 },
  {
    name: 'karst-river',
    query: '?level=karst&autopilot',
    wait: 3000,
    place: { x: 0, y: 18, z: 0, yaw: 0, phase: 0.03 },
  },
  {
    name: 'karst-mist',
    query: '?level=karst&autopilot',
    wait: 3000,
    place: { x: 0, y: 230, z: -200, yaw: 0.3, pitch: -0.25, phase: 0.05 },
  },
  {
    name: 'karst-golden',
    query: '?level=karst&autopilot',
    wait: 3000,
    place: { x: 200, y: 60, z: 300, yaw: 2.2, phase: 0.5 },
  },
  {
    name: 'karst-night',
    query: '?level=karst&autopilot',
    wait: 3000,
    place: { x: 223, y: 17, z: 139, yaw: 1.2, phase: 0.86 },
  },
  // Aurora Fjords (default seed).
  { name: 'fjord-title', query: '?level=fjord', wait: 4500 },
  {
    name: 'fjord-aurora',
    query: '?level=fjord&autopilot',
    wait: 3000,
    place: { x: 0, y: 22, z: 100, yaw: 0, phase: 0.86 },
  },
  {
    name: 'fjord-day',
    query: '?level=fjord&autopilot',
    wait: 3000,
    place: { x: 0, y: 30, z: -150, yaw: 0, phase: 0.25 },
  },
  {
    name: 'fjord-dawn',
    query: '?level=fjord&autopilot',
    wait: 3000,
    place: { x: 0, y: 230, z: -200, yaw: 0, pitch: -0.25, phase: 0.05 },
  },
  {
    name: 'fjord-hamlet',
    query: '?level=fjord&autopilot',
    wait: 3000,
    place: { x: 202, y: 15, z: -822, yaw: 1.15, phase: 0.9 },
  },
  // City of Gold (default seed).
  { name: 'jerusalem-title', query: '?level=jerusalem', wait: 4500 },
  {
    name: 'jerusalem-olives',
    query: '?level=jerusalem&autopilot',
    wait: 3000,
    place: { x: -640, y: 128, z: -95, yaw: Math.PI / 2, pitch: -0.05, phase: 0.47 },
  },
  {
    name: 'jerusalem-roofs',
    query: '?level=jerusalem&autopilot',
    wait: 3000,
    place: { x: 120, y: 86, z: -42, yaw: Math.PI / 2, pitch: -0.12, phase: 0.5 },
  },
  {
    name: 'jerusalem-dome',
    query: '?level=jerusalem&autopilot',
    wait: 3000,
    place: { x: -330, y: 96, z: -40, yaw: 1.75, pitch: -0.05, phase: 0.47 },
  },
  {
    name: 'jerusalem-night',
    query: '?level=jerusalem&autopilot',
    wait: 3000,
    place: { x: -540, y: 128, z: -95, yaw: Math.PI / 2, phase: 0.86 },
  },
  // Red Canyons (default seed).
  { name: 'canyon-title', query: '?level=canyon', wait: 4500 },
  {
    name: 'canyon-arch',
    query: '?level=canyon&autopilot',
    wait: 3000,
    place: { x: -282, y: 22, z: -863, yaw: 0.08, phase: 0.24 },
  },
  {
    name: 'canyon-sunset',
    query: '?level=canyon&autopilot',
    wait: 3000,
    place: { x: 150, y: 60, z: 0, yaw: 2.37, phase: 0.5 },
  },
  {
    name: 'canyon-hoodoos',
    query: '?level=canyon&autopilot',
    wait: 3000,
    place: { x: -336, y: 150, z: 850, yaw: 0, pitch: -0.2, phase: 0.5 },
  },
  {
    name: 'canyon-night',
    query: '?level=canyon&autopilot',
    wait: 3000,
    place: { x: 100, y: 26, z: 0, yaw: Math.PI / 2, phase: 0.86 },
  },
  // Sea of Clouds (default seed).
  { name: 'peaks-title', query: '?level=peaks', wait: 4500 },
  {
    name: 'peaks-gate',
    query: '?level=peaks&autopilot',
    wait: 3000,
    place: { x: 0, y: 112, z: 190, yaw: 0, phase: 0.02 },
  },
  {
    name: 'peaks-day',
    query: '?level=peaks&autopilot',
    wait: 3000,
    place: { x: 0, y: 90, z: 150, yaw: 0.6, phase: 0.25 },
  },
  {
    name: 'peaks-above',
    query: '?level=peaks&autopilot',
    wait: 3000,
    place: { x: 380, y: 200, z: 250, yaw: -1.2, pitch: -0.15, phase: 0.1 },
  },
  {
    name: 'peaks-dusk',
    query: '?level=peaks&autopilot',
    wait: 3000,
    place: { x: -150, y: 110, z: 500, yaw: 2.6, pitch: -0.05, phase: 0.68 },
  },
  // Coral Atolls (default seed).
  { name: 'atoll-title', query: '?level=atoll', wait: 4500 },
  {
    name: 'atoll-lagoon',
    query: '?level=atoll&autopilot',
    wait: 3000,
    place: { x: 0, y: 40, z: 180, yaw: 0.6, pitch: -0.05, phase: 0.3 },
  },
  {
    name: 'atoll-islet',
    query: '?level=atoll&autopilot',
    wait: 3000,
    place: { x: 30, y: 9, z: 800, yaw: 0.2, phase: 0.2 },
  },
  {
    name: 'atoll-pier',
    query: '?level=atoll&autopilot',
    wait: 3000,
    place: { x: -40, y: 14, z: 300, yaw: -1.3, pitch: -0.05, phase: 0.5 },
  },
  {
    name: 'atoll-night',
    query: '?level=atoll&autopilot',
    wait: 3000,
    place: { x: 120, y: 30, z: -20, yaw: 2.0, pitch: -0.15, phase: 0.88 },
  },
  // Ringmoon Shallows (default seed).
  { name: 'ringmoon-title', query: '?level=ringmoon', wait: 4500 },
  {
    name: 'ringmoon-ship',
    query: '?level=ringmoon&autopilot',
    wait: 3000,
    place: { x: 0, y: 12, z: 330, yaw: 0, pitch: 0.12, phase: 0.36 },
  },
  {
    name: 'ringmoon-grove',
    query: '?level=ringmoon&autopilot',
    wait: 3000,
    place: { x: 0, y: 60, z: 150, yaw: 0, pitch: -0.08, phase: 0.5 },
  },
  {
    name: 'ringmoon-high',
    query: '?level=ringmoon&autopilot',
    wait: 3000,
    place: { x: -200, y: 200, z: 100, yaw: 0.18, pitch: -0.3, phase: 0.62 },
  },
  {
    name: 'ringmoon-night',
    query: '?level=ringmoon&autopilot',
    wait: 3000,
    place: { x: 0, y: 14, z: 100, yaw: 0, phase: 0.86 },
  },
  // Maple Valley (default seed): through the gate in the lake, up a tunnel of gates, a
  // temple in the golden hour, the floating lanterns by night.
  { name: 'maple-title', query: '?level=maple', wait: 4500 },
  {
    name: 'maple-gate',
    query: '?level=maple&autopilot',
    wait: 3000,
    place: { x: -137, y: 9, z: -26, yaw: -1.07, pitch: 0.05, phase: 0.4 },
  },
  {
    name: 'maple-gates',
    query: '?level=maple&autopilot',
    wait: 3000,
    place: { x: 304, y: 22, z: -808, yaw: 0.26, pitch: -0.1, phase: 0.42 },
  },
  {
    name: 'maple-temple',
    query: '?level=maple&autopilot',
    wait: 3000,
    place: { x: -393, y: 30, z: -55, yaw: 3.28, pitch: -0.08, phase: 0.5 },
  },
  {
    name: 'maple-town',
    query: '?level=maple&autopilot',
    wait: 3000,
    place: { x: -162.2, y: 9.1, z: 174.6, yaw: -1.11, pitch: -0.03, phase: 0.44 },
  },
  {
    name: 'maple-hamlet',
    query: '?level=maple&autopilot',
    wait: 3000,
    place: { x: 871, y: 45, z: -925, yaw: 0, pitch: -0.38, phase: 0.42 },
  },
  {
    name: 'maple-night',
    query: '?level=maple&autopilot',
    wait: 3000,
    place: { x: -100, y: 14, z: 0, yaw: -1.57, phase: 0.86 },
  },
  // Salt Mirror (default seed): the mirror at dusk from on high, the lodge and its flags, the
  // flamingos in their red lagoon, the old train on the crust, stars above and below by night.
  { name: 'salt-title', query: '?level=salt', wait: 4500 },
  {
    name: 'salt-mirror',
    query: '?level=salt&autopilot',
    wait: 3000,
    place: { x: 0, y: 70, z: -150, yaw: 0, pitch: -0.3, phase: 0.62 },
  },
  {
    name: 'salt-lodge',
    query: '?level=salt&autopilot',
    wait: 3000,
    place: { x: -165, y: 9, z: 215, yaw: 0.5, pitch: -0.05, phase: 0.62 },
  },
  {
    name: 'salt-flamingos',
    query: '?level=salt&autopilot',
    wait: 3000,
    place: { x: 330, y: 5, z: 95, yaw: 0.4, pitch: -0.12, phase: 0.3 },
  },
  {
    name: 'salt-train',
    query: '?level=salt&autopilot',
    wait: 3000,
    place: { x: -612, y: 9, z: 838, yaw: -0.42, pitch: -0.06, phase: 0.45 },
  },
  {
    name: 'salt-night',
    query: '?level=salt&autopilot',
    wait: 3000,
    place: { x: 0, y: 5, z: 60, yaw: 0, pitch: 0.05, phase: 0.88 },
  },
  // Dune Sea (default seed): the swell at golden hour, the home oasis and its village, the
  // caravan, the buried city, the Mother Dune, the Milky Way by night, a balloon by day and
  // glowing after dark.
  { name: 'dunes-title', query: '?level=dunes', wait: 4500 },
  {
    name: 'dunes-swell',
    query: '?level=dunes&autopilot',
    wait: 3000,
    place: { x: -31, y: 80, z: 1500, yaw: 0, pitch: -0.1, phase: 0.56 },
  },
  {
    name: 'dunes-oasis',
    query: '?level=dunes&autopilot',
    wait: 3000,
    place: { x: -10, y: 14, z: 690, yaw: -0.53, pitch: -0.05, phase: 0.55 },
  },
  {
    name: 'dunes-caravan',
    query: '?level=dunes&autopilot',
    wait: 3000,
    place: { x: 30, y: 6, z: 150, yaw: -0.4, pitch: -0.08, phase: 0.5 },
  },
  {
    name: 'dunes-ruins',
    query: '?level=dunes&autopilot',
    wait: 3000,
    place: { x: -120, y: 14, z: 330, yaw: -0.64, pitch: -0.05, phase: 0.45 },
  },
  {
    name: 'dunes-mother',
    query: '?level=dunes&autopilot',
    wait: 3000,
    place: { x: 0, y: 30, z: 600, yaw: 0.35, pitch: 0.02, phase: 0.55 },
  },
  {
    name: 'dunes-night',
    query: '?level=dunes&autopilot',
    wait: 3000,
    place: { x: -75, y: 20, z: 0, yaw: 0.3, pitch: 0.35, phase: 0.88 },
  },
  {
    name: 'dunes-balloon',
    query: '?level=dunes&autopilot',
    wait: 3000,
    place: { x: 115, y: 90, z: 322, yaw: 0.33, pitch: 0.06, phase: 0.52 },
  },
  {
    name: 'dunes-lantern',
    query: '?level=dunes&autopilot',
    wait: 3000,
    place: { x: 115, y: 90, z: 322, yaw: 0.33, pitch: 0.06, phase: 0.9 },
  },
  // Storm Coast (default seed): the opening run along the wall to the Old Man, the Old Man
  // before the cliffs from the sea, the tower on the cliff top, the cliff face close, and a
  // lighthouse's beam by night.
  { name: 'coast-title', query: '?level=coast', wait: 4500 },
  {
    name: 'coast-run',
    query: '?level=coast&autopilot',
    wait: 3000,
    place: { x: -112, y: 12, z: -35, yaw: -1.97, pitch: 0.04, phase: 0.42 },
  },
  {
    name: 'coast-oldman',
    query: '?level=coast&autopilot',
    wait: 3000,
    place: { x: -278, y: 26, z: -485, yaw: -0.94, pitch: 0.14, phase: 0.45 },
  },
  {
    name: 'coast-tower',
    query: '?level=coast&autopilot',
    wait: 3000,
    place: { x: -483, y: 168, z: -173, yaw: -1.47, pitch: -0.08, phase: 0.33 },
  },
  {
    name: 'coast-wall',
    query: '?level=coast&autopilot',
    wait: 3000,
    place: { x: -500, y: 40, z: -246, yaw: 0.09, pitch: 0.15, phase: 0.35 },
  },
  {
    name: 'coast-night',
    query: '?level=coast&autopilot',
    wait: 3000,
    place: { x: -814, y: 70, z: -788, yaw: -0.83, pitch: 0.12, phase: 0.86 },
  },
  // Ivy City (default seed): the flooded avenue at first light, the Crown Tower's great tree,
  // the old wheel and the roofs in the golden hour, and the fireflies round the pool by night.
  { name: 'ivy-title', query: '?level=ivy', wait: 4500 },
  {
    name: 'ivy-run',
    query: '?level=ivy&autopilot',
    wait: 3000,
    place: { x: 0, y: 12, z: 60, yaw: 0, pitch: 0.04, phase: 0.07 },
  },
  {
    name: 'ivy-crown',
    query: '?level=ivy&autopilot',
    wait: 3000,
    place: { x: -80, y: 150, z: 680, yaw: 0.59, pitch: -0.1, phase: 0.3 },
  },
  {
    name: 'ivy-wheel',
    query: '?level=ivy&autopilot',
    wait: 3000,
    place: { x: -10, y: 36, z: 262, yaw: 0.8, pitch: 0.05, phase: 0.47 },
  },
  {
    name: 'ivy-roofs',
    query: '?level=ivy&autopilot',
    wait: 3000,
    place: { x: 0, y: 60, z: 150, yaw: 0, pitch: 0, phase: 0.5 },
  },
  {
    name: 'ivy-night',
    query: '?level=ivy&autopilot',
    wait: 3000,
    place: { x: 0, y: 6, z: 690, yaw: 0.15, pitch: 0.1, phase: 0.88 },
  },
  // Glacier Shelf (default seed): down the rift to the Blue Gate under the midnight sun, the
  // station and its icebreaker, the shelf's meltwater, seracs and falls, a berg off the calving
  // front with the sundogs, the rifts by day from above, and the rift by night.
  { name: 'glacier-title', query: '?level=glacier', wait: 4500 },
  {
    name: 'glacier-gate',
    query: '?level=glacier&autopilot',
    wait: 3000,
    place: { x: 0, y: 16, z: 80, yaw: 0, pitch: 0.04, phase: 0.5 },
  },
  {
    name: 'glacier-station',
    query: '?level=glacier&autopilot',
    wait: 3000,
    place: { x: -10, y: 62, z: 170, yaw: -0.75, pitch: -0.3, phase: 0.5 },
  },
  {
    name: 'glacier-shelf',
    query: '?level=glacier&autopilot',
    wait: 3000,
    place: { x: 0, y: 60, z: 150, yaw: 0.8, pitch: 0, phase: 0.5 },
  },
  {
    name: 'glacier-sea',
    query: '?level=glacier&autopilot',
    wait: 3000,
    place: { x: 560, y: 22, z: -1770, yaw: 0.1, pitch: -0.05, phase: 0.5 },
  },
  {
    name: 'glacier-rifts',
    query: '?level=glacier&autopilot',
    wait: 3000,
    place: { x: 0, y: 150, z: -160, yaw: 0, pitch: -0.3, phase: 0.3 },
  },
  {
    name: 'glacier-night',
    query: '?level=glacier&autopilot',
    wait: 3000,
    place: { x: 0, y: 16, z: 100, yaw: 0, pitch: 0.05, phase: 0.86 },
  },
  // Firefly Bayou (default seed): the home channel by moonlight past the lit cabin, the Old
  // Cypress on its islet across Moon Lake, a moss-hung grove in the afternoon, the same grove
  // against the sunset.
  { name: 'bayou-title', query: '?level=bayou', wait: 4500 },
  {
    name: 'bayou-cabin',
    query: '?level=bayou&autopilot',
    wait: 3000,
    place: { x: 8, y: 7, z: 150, yaw: 0.55, pitch: -0.05, phase: 0.9 },
  },
  {
    name: 'bayou-cypress',
    query: '?level=bayou&autopilot',
    wait: 3000,
    place: { x: 20, y: 22, z: 340, yaw: -0.15, pitch: -0.08, phase: 0.88 },
  },
  {
    name: 'bayou-grove',
    query: '?level=bayou&autopilot',
    wait: 3000,
    place: { x: -90, y: 14, z: 520, yaw: -0.75, pitch: -0.12, phase: 0.45 },
  },
  {
    name: 'bayou-dusk',
    query: '?level=bayou&autopilot',
    wait: 3000,
    place: { x: -105, y: 12, z: 545, yaw: -0.62, pitch: -0.1, phase: 0.7 },
  },
  // Quiet Orbit (default seed): sunrise over the Earth's edge through the garden ring, the
  // garden moon by day, the ice river, low over the glowing air under the aurora.
  { name: 'orbit-title', query: '?level=orbit', wait: 9000 },
  {
    name: 'orbit-sunrise',
    query: '?level=orbit&autopilot',
    wait: 3000,
    place: { x: 0, y: 176, z: 150, yaw: 0, pitch: 0, phase: 0.12 },
  },
  {
    name: 'orbit-moon',
    query: '?level=orbit&autopilot',
    wait: 3000,
    place: { x: 215, y: 185, z: 880, yaw: 0, pitch: 0, phase: 0.3 },
  },
  {
    name: 'orbit-ice',
    query: '?level=orbit&autopilot',
    wait: 3000,
    place: { x: 275, y: 85, z: 560, yaw: 0, pitch: 0, phase: 0.2 },
  },
  {
    name: 'orbit-night',
    query: '?level=orbit&autopilot',
    wait: 3000,
    place: { x: 0, y: 44, z: 120, yaw: 0.2, pitch: 0.02, phase: 0.88 },
  },
  // Whalesong Deep (default seed): the reef and its arch with the whales over it, the house in
  // the abyss, the galleon in the kelp, out through the surface.
  { name: 'deep-title', query: '?level=deep', wait: 9000 },
  {
    name: 'deep-reef',
    query: '?level=deep&autopilot',
    wait: 3000,
    place: { x: 0, y: 187, z: 165, yaw: 0, pitch: 0, phase: 0.3 },
  },
  {
    name: 'deep-house',
    query: '?level=deep&autopilot',
    wait: 3000,
    place: { x: -20, y: 58, z: 735, yaw: -0.15, pitch: 0, phase: 0.86 },
  },
  {
    name: 'deep-wreck',
    query: '?level=deep&autopilot',
    wait: 3000,
    place: { x: 850, y: 112, z: 1240, yaw: 2, pitch: 0, phase: 0.3 },
  },
  {
    name: 'deep-leap',
    query: '?level=deep&autopilot',
    wait: 3000,
    place: { x: 0, y: 249, z: 430, yaw: 0.2, pitch: 0.12, phase: 0.5 },
  },
  // Unpainted Valley (default seed). `open` lists flowers (their cells) already in bloom.
  { name: 'paper-title', query: '?level=paper&journey=5900', wait: 7000 },
  {
    name: 'paper-bloom',
    query: '?level=paper&autopilot',
    wait: 2500,
    place: {
      x: 0,
      y: 62,
      z: 130,
      yaw: 0.02,
      pitch: -0.12,
      phase: 0.24,
      open: [[0, 0]],
      since: 1.3,
    },
  },
  {
    name: 'paper-village',
    query: '?level=paper&autopilot',
    wait: 2500,
    place: { x: 95, y: 34, z: 300, yaw: 0.9, pitch: -0.1, phase: 0.3, open: [[0, 0]], since: 9 },
  },
  {
    name: 'paper-colours',
    query: '?level=paper&autopilot',
    wait: 2500,
    place: {
      x: -250,
      y: 190,
      z: -150,
      yaw: 0.35,
      pitch: -0.28,
      phase: 0.24,
      open: PAPER_ROUND,
      since: 7,
    },
  },
  {
    name: 'paper-night',
    query: '?level=paper&autopilot',
    wait: 2500,
    place: {
      x: 60,
      y: 60,
      z: 180,
      yaw: -0.35,
      pitch: 0.05,
      phase: 0.86,
      open: PAPER_ROUND,
      since: 7,
    },
  },
  // Two and a half minutes from flower to flower, then the Rest card with the picture they made.
  { name: 'paper-picture', query: '?level=paper&autopilot', wait: 3000, rest: 150 },
  // Patchwork Year (default seed). `wound` is how much of the first spool's year is on it, and
  // `since` the seconds since it burst into its tree.
  { name: 'quilt-title', query: '?level=quilt&journey=6100', wait: 7000 },
  {
    name: 'quilt-wind',
    query: '?level=quilt&autopilot',
    wait: 2500,
    place: { x: -96, y: 41, z: 176, yaw: 0.35, pitch: -0.02, phase: 0.24, wound: 0.8 },
  },
  {
    name: 'quilt-tree',
    query: '?level=quilt&autopilot',
    wait: 2500,
    place: { x: 0, y: 48, z: 90, yaw: -0.12, pitch: -0.04, phase: 0.24, wound: 1, since: 9 },
  },
  {
    name: 'quilt-cat',
    query: '?level=quilt&autopilot',
    wait: 2500,
    place: { x: 240, y: 62, z: 40, yaw: 0.7, pitch: -0.22, phase: 0.26 },
  },
  {
    name: 'quilt-night',
    query: '?level=quilt&autopilot',
    wait: 2500,
    place: { x: 60, y: 95, z: 200, yaw: 1.2, pitch: 0.02, phase: 0.9, wound: 1, since: 9 },
  },
  // Hollow Sky (default seed). `shower` is the pearl that burst `since` seconds ago.
  { name: 'hollow-title', query: '?level=hollow&journey=6350', wait: 7000 },
  {
    name: 'hollow-pearl',
    query: '?level=hollow&autopilot',
    wait: 2500,
    place: { x: 0, y: 218, z: 568, yaw: 0, pitch: 0.3, phase: 0.2 },
  },
  {
    name: 'hollow-bloom',
    query: '?level=hollow&autopilot',
    wait: 2500,
    place: { x: 800, y: 95, z: 838, yaw: 0, pitch: -0.25, phase: 0.2, shower: 0, since: 7.5 },
  },
  {
    name: 'hollow-golden',
    query: '?level=hollow&autopilot',
    wait: 2500,
    place: { x: 200, y: 105, z: 300, yaw: 0.3, pitch: 0, phase: 0.5 },
  },
  {
    name: 'hollow-night',
    query: '?level=hollow&autopilot',
    wait: 2500,
    place: { x: 0, y: 26, z: 100, yaw: 0, pitch: 0.02, phase: 0.86 },
  },
  // Worlds Ajar (default seed). `realm` is the world the bird is in.
  { name: 'gates-title', query: '?level=gates&journey=6600', wait: 7000 },
  {
    name: 'gates-rings',
    query: '?level=gates&autopilot',
    wait: 2500,
    place: { x: 0, y: 39, z: 130, yaw: 0, pitch: 0, phase: 0.24, realm: 0 },
  },
  {
    name: 'gates-tide',
    query: '?level=gates&autopilot',
    wait: 2500,
    place: { x: -180, y: 30, z: 200, yaw: 0.9, pitch: 0, phase: 0.95, realm: 1 },
  },
  {
    name: 'gates-glow',
    query: '?level=gates&autopilot',
    wait: 2500,
    place: { x: -60, y: 32, z: 240, yaw: -0.6, pitch: 0, phase: 0.25, realm: 2 },
  },
  {
    name: 'gates-frost',
    query: '?level=gates&autopilot',
    wait: 2500,
    place: { x: -60, y: 30, z: 240, yaw: -0.6, pitch: 0, phase: 0.25, realm: 3 },
  },
  // Eden (default seed): Tal's picture, the venue, the couple's picture, lanterns by night.
  { name: 'eden-title', query: '?level=eden', wait: 4500 },
  {
    name: 'eden-tal',
    query: '?level=eden&autopilot',
    wait: 3000,
    place: { x: 172.2, y: 32.5, z: 1274.1, yaw: 0.284, pitch: -0.02, phase: 0.5 },
  },
  {
    name: 'eden-venue',
    query: '?level=eden&autopilot',
    wait: 3000,
    place: { x: 269.7, y: 68, z: 3488.4, yaw: 0.497, pitch: -0.22, phase: 0.52 },
  },
  {
    name: 'eden-couple',
    query: '?level=eden&autopilot',
    wait: 3000,
    place: { x: 335, y: 22, z: 3574.5, yaw: 0.842, pitch: -0.02, phase: 0.5 },
  },
  {
    name: 'eden-night',
    query: '?level=eden&autopilot',
    wait: 3000,
    place: { x: 263.7, y: 78, z: 3447.6, yaw: 0.436, pitch: -0.05, phase: 0.86 },
  },
];

/** Park the bird at a viewpoint (paused, so nothing moves), build the world around it. */
function place(p) {
  const g = window.__dw;
  g.setMode('paused');
  // Unpainted Valley: flowers opened `since` seconds ago, their paint run out over the land.
  for (const [i, j] of p.open ?? []) {
    const f = g.world.layout.flower(i, j);
    const s = { ...g.flight, x: f.x, y: f.heart + 16, z: f.z, yaw: 0, flapped: false };
    g.world.flowers.wake(f);
    for (let k = 0; k < (1.6 + p.since) * 60; k++) {
      s.z = f.z + Math.max(0, k / 60 - 1.6) * 25;
      g.world.assist(s, {});
    }
  }
  // Patchwork Year: the first spool, wound so far.
  if (p.wound) {
    const { winder, layout, spools } = g.world;
    const f = layout.spool(0, 0);
    const w = { f, share: p.wound, turn: -1, from: 0, mixed: false, since: p.since ?? -1 };
    winder.reset();
    winder.byId.set(f.id, w);
    winder.wound.push(w);
    spools.lastCount = -1;
  }
  // Hollow Sky: a pearl burst a while ago, by a bird going this way.
  if (p.shower !== undefined) {
    const { pearls, layout } = g.world;
    pearls.reset();
    pearls.showers.push({ k: p.shower, z: layout.pearlZ(p.shower), on: 1, since: p.since });
  }
  // Worlds Ajar: put there, not flown there (it would have gone through rings on the way).
  if (p.realm !== undefined) {
    const { ways } = g.world;
    ways.px = NaN;
    ways.step(p.x, p.y, p.z);
    ways.realm = p.realm;
  }
  Object.assign(g.flight, { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch ?? 0, bank: 0 });
  g.flight.pitchSpring.x = p.pitch ?? 0;
  for (const k of ['x', 'y', 'z', 'yaw', 'pitch', 'bank']) g.prev[k] = g.flight[k];
  g.day.setPhase(p.phase);
  g.world.prime(p.x, p.z);
  g.chase.snap();
  document.getElementById('ui').style.display = 'none';
}

// Real GPU where available (much faster); SwiftShader elsewhere.
const angle = process.platform === 'win32' ? 'd3d11' : 'swiftshader';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH, // optional: a system Chromium instead of Playwright's
  args: [`--use-angle=${angle}`, '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
for (const s of shots.filter((s) => s.name.startsWith(only))) {
  const ctx = await browser.newContext({
    viewport: s.viewport ?? { width: 1280, height: 720 },
    hasTouch: !!s.mobile,
    isMobile: !!s.mobile,
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`[${s.name}] pageerror:`, e.message));
  await page.goto(base + s.query);
  if (s.place) {
    await page.waitForTimeout(1500);
    await page.evaluate(place, s.place);
  }
  if (s.rest) {
    await page.waitForFunction(() => window.__dw?.mode === 'playing');
    await page.evaluate((secs) => {
      const g = window.__dw;
      // From one sleeping flower to the next (left to itself the bot loiters round lanterns).
      const { layout, flowers } = g.world;
      const steer = g.autopilotInput;
      const near = [];
      g.autopilotInput = (inp) => {
        const s = g.flight;
        near.length = 0;
        layout.flowersNear(s.x, s.z, 1200, near);
        const cost = (f) => {
          const turn = Math.atan2(f.x - s.x, f.z - s.z) - s.yaw;
          return Math.hypot(f.x - s.x, f.z - s.z) * (1.6 - Math.cos(turn));
        };
        const f = near.filter((n) => flowers.asleep(n)).sort((a, b) => cost(a) - cost(b))[0];
        if (f) g.autopilotTarget = { x: f.x, y: f.heart + 10, z: f.z };
        steer.call(g, inp);
      };
      for (let k = 0; k < secs * 60; k++) g.step(1 / 60);
    }, s.rest);
    await page.waitForTimeout(600);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(700);
    await page.evaluate(() => document.querySelector('#rest-btn').click());
    await page.waitForSelector('.rest-picture.open', { timeout: 40000 });
  }
  await page.waitForTimeout(s.wait);
  await page.screenshot({ path: `${out}/${s.name}.jpg`, type: 'jpeg', quality: 82 });
  console.log('saved', `${out}/${s.name}.jpg`);
  await ctx.close();
}
await browser.close();
