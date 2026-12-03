/**
 * What's new, for players: every release that changed something a player can see or feel,
 * newest first. The first entry's version is the game's version (package.json must match; a
 * test checks). Pure: Settings saves the last version a player has seen, the Menu draws it.
 *
 * Adding to it (see CLAUDE.md): a player-facing change adds a line to the top entry while that
 * version is unreleased on `main`; once it has shipped, start a new entry above it and bump
 * package.json (minor for something new to fly or see, patch for fixes and small tweaks).
 * Write for players, in the game's voice: what they will notice, not how it was built.
 */

export interface ChangelogEntry {
  /** Semver, `major.minor.patch`. */
  version: string;
  /** The day it reached players, `YYYY-MM-DD`. */
  date: string;
  /** A few words for the release. */
  title: string;
  items: readonly string[];
}

export const CHANGELOG: readonly ChangelogEntry[] = [
  {
    version: '0.12.0',
    date: '2026-12-03',
    title: 'Four new wings',
    items: [
      'Four new birds join the journey, each with its own plumage and way of flying: the Falcon, the Kingfisher, the Owl and the Kestrel.',
      'The Falcon owns the stoop, diving steeper and faster with a roaring pull-out; the Kingfisher glides deeper and longer under clouds and water before bursting free in a plume of spray.',
      'The Owl glides slow and whisper-quiet, drawing wisps from afar and holding its flow longer; the Kestrel beats with a rapid flutter and corkscrews upward on every barrel roll.',
      'Every bird now carries its own voice and air: a mist wake when the Swallow skims water, taller swirling updrafts for the Crane, ember flares when the Phoenix flaps or rolls, and a steady flame glow on the Phoenix in any plumage.',
      'Smoother, cooler flight on iPhones and older Android phones, with lighter audio and quieter menus.',
    ],
  },
  {
    version: '0.11.0',
    date: '2026-12-02',
    title: 'Dune Sea',
    items: [
      'A new place to fly, the last on the journey before the Phoenix: the Dune Sea, an endless ocean of sand in the last of the golden hour. Ride the swell: the wisps rise over every crest and pour down every slip face, and great ridges run to the horizon.',
      'Oases wait in the corridors between the dunes, with palms round a pool, villages of mud brick and fires by the tents. Caravans of camels walk between them, a lantern swinging at the head of each line, and the columns of buried cities stand half drowned in the sand. Star dunes tower over it all.',
      'Hot-air balloons hang over the sand to swing round, gazelles bound across the corridors, fennec foxes sit by the tents, and now and then a falcon comes to fly alongside you.',
      'The dunes rise and fall from low fields to mountains of sand, and the sand itself looks like sand.',
      'Stay for the night: the moon silvers the sand, the balloons glow like lanterns and the Milky Way rises over the dunes.',
      'The Phoenix now waits a little further along the journey, after the Dune Sea.',
      'The way-home light is gentler: a single arrow, and the glow grows warmer the farther you have turned from the beacon.',
    ],
  },
  {
    version: '0.10.0',
    date: '2026-12-01',
    title: 'Salt Mirror',
    items: [
      'A new place to fly, the last on the journey before the Phoenix: Salt Mirror, a vast salt flat under a film of water that mirrors the whole sky. Skim low over your own reflection toward an island of giant cacti, and stay for dusk, when the sky turns pink above and below.',
      'Flamingos wade in lagoons of red water and fly over them in long skeins, salt is raked into rows of white heaps in the shallows, flags fly before a lodge built of salt, and an old train lies rusting out on the dry crust. Snow-capped volcanoes ring the horizon.',
      'After dark the mirror fills with stars: fly low enough and you glide between two skies.',
      'The Phoenix now waits a little further along the journey, after Salt Mirror.',
    ],
  },
  {
    version: '0.9.3',
    date: '2026-11-30',
    title: 'Straight to the heart',
    items: [
      'Rising air is back in plenty: columns of swirling wind turn up far more often to launch you skyward.',
      'In Eden the wisps now lead straight from stop to stop, from the very first moment, without wandering off between them.',
      'The glow that points to a beacon out of view is bolder now, with a bright double arrow that shows sooner.',
    ],
  },
  {
    version: '0.9.2',
    date: '2026-11-29',
    title: 'This way',
    items: [
      'Lost sight of the beacon? A warm glow now gathers at the edge of the screen on the side it lies, and fades once it’s back in view.',
    ],
  },
  {
    version: '0.9.1',
    date: '2026-11-29',
    title: 'Updrafts',
    items: [
      'Rising air finally lifts you: fly into a column of swirling wind and it launches you high into the sky, no circling needed. The Crane rides it higher still.',
      'Columns of rising air are rarer now, and they look like what they are, spirals of wind climbing from the ground, so you’ll never mistake one for a beacon. When the wisps lead you into one, follow them up.',
    ],
  },
  {
    version: '0.9.0',
    date: '2026-11-28',
    title: 'Maple Valley',
    items: [
      'A new place to fly, the last on the journey before the Phoenix: Maple Valley, a mountain valley in full autumn colour. Glide through the great gate standing in the temple lake, climb tunnels of red gates up the hillsides, and stay for dusk, when lanterns float out on the water.',
      'Maple Valley is alive: geese cross high overhead in long V lines, crows wheel round the pagodas, smoke curls from the farms and the temples’ incense, boats are poled along the river and across the lake, and red dragonflies hover over the meadows when you fly low.',
      'Small villages fill Maple Valley: riverside towns of low wooden townhouses with lanterns at their doors (fly down the street between them) and thatched hamlets among the harvested rice fields.',
      'The Phoenix now waits a little further along the journey, after Maple Valley.',
    ],
  },
  {
    version: '0.8.0',
    date: '2026-11-27',
    title: 'A quieter title',
    items: [
      'A calmer title: the sky and your bird in the middle, everything you choose at the bottom under your thumb.',
      'Swipe the places to choose one: the card that settles in the middle is where you’ll fly. A locked one says how much light it needs.',
      'Settings opens from the title too and sits at the bottom of the screen, with What’s new under Done. A glow on Settings tells you when there is something new.',
      'The pause card and Birds rest at the bottom, so your bird stays in view.',
      'Music and sound effects each have their own button in Settings; your device’s volume sets how loud.',
    ],
  },
  {
    version: '0.7.1',
    date: '2026-11-27',
    title: 'A flock for every land',
    items: [
      'Each level now gathers its own flock: the birds you meet in a land stay and fly with you there.',
      'Installing Driftwing from the launch card now just says it’s installed, without the how-to steps, and stops asking.',
    ],
  },
  {
    version: '0.7.0',
    date: '2026-11-26',
    title: 'Journeys and a flock',
    items: [
      'Journeys in every level: a beacon rises over a landmark ahead. Fly through its light to arrive.',
      'A stray bird waits on a lit cairn at each journey’s end and joins your flock, which stays with you from flight to flight.',
      'Sea of Clouds: dive into the cloud sea and glide through it for a breath.',
      'Coral Atolls: glide under deep water for a breath, the reef in sight.',
      'Lanterns hold notes: reach one to read its message.',
      'Fullscreen at launch, with how to install Driftwing as an app on your phone or computer.',
      'What’s new: this list, and the version on the title. A glow tells you when there is more.',
    ],
  },
  {
    version: '0.6.0',
    date: '2026-11-18',
    title: 'Lived-in worlds',
    items: [
      'Every level is lived-in: villages, farms, boats, flocks and wildlife along the way.',
      'Soft sun shadows, drifting cloud shadows, light shafts and grass.',
      'Smoother on phones.',
      'Neon Bay: real bridges, a bayside road and a promenade where the city meets the sea.',
      'Sea of Clouds: the cloud sea heaves and drifts, and its banks change shape.',
      'Boost with one hand: tap to boost. The loop is gone.',
      'Pause and Rest fade back to the title.',
    ],
  },
  {
    version: '0.5.0',
    date: '2026-11-13',
    title: 'Lagoons and a ringed moon',
    items: [
      'New level: Coral Atolls, turquoise lagoons, palm islets and coral reefs.',
      'New level: Ringmoon Shallows, a jade sea of leaning spires under a ringed giant.',
      'Hidden discoveries to find in every level.',
      'A calmer title, gentle first-flight hints and a quieter HUD.',
      'A compact pause menu, left-handed controls and a level row you can swipe.',
    ],
  },
  {
    version: '0.4.0',
    date: '2026-11-11',
    title: 'Birds and the Sea of Clouds',
    items: [
      'Birds: pick your bird, its plumage and its wingtip trail.',
      'Three new birds to earn: the nimble Swallow, the Crane for long glides and thermals, and the blazing Phoenix.',
      'New level: Sea of Clouds, granite spires above a sea of cloud at sunrise.',
      'Install Driftwing as an app and fly offline.',
      'Neon Bay: wisp runs turn and change lanes, so the city asks for steering.',
    ],
  },
  {
    version: '0.3.0',
    date: '2026-10-31',
    title: 'The journey',
    items: [
      'New level: Red Canyons, desert canyons, stone arches and mesas.',
      'Light you gather adds up over every flight and opens new places along the journey.',
      'Rest: end a flight and see how it went.',
      'More painterly worlds, and a finer bird with arched wings and tail streamers.',
    ],
  },
  {
    version: '0.2.0',
    date: '2026-10-24',
    title: 'City of Gold',
    items: [
      'New level: City of Gold, Jerusalem’s stone and hills.',
      'More ways to steer by touch: a D-pad, side arrows, or split pads under each thumb.',
    ],
  },
  {
    version: '0.1.0',
    date: '2026-10-16',
    title: 'First flight',
    items: [
      'Glide over the Highlands, Neon Bay, Jade River and the Aurora Fjords.',
      'Tricks: barrel rolls and dive-bombs.',
      'Lit lanterns to fly through.',
      'Fullscreen, and a second finger to boost.',
    ],
  },
];

/** The game's version: the newest entry's. */
export const VERSION: string = CHANGELOG[0].version;

const parse = (v: string): number[] => v.split('.').map((n) => Number(n) || 0);

/** Negative if `a` is older than `b`, positive if newer, 0 if the same. */
export function compareVersions(a: string, b: string): number {
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** The entries a player who last saw `seen` hasn't seen yet (none if `seen` is current). */
export function unseen(seen: string, log: readonly ChangelogEntry[] = CHANGELOG): ChangelogEntry[] {
  return log.filter((e) => compareVersions(e.version, seen) > 0);
}

/**
 * The version a player last saw, from what was saved. Nothing saved: a new player has seen
 * everything (nothing to announce), while someone who played before versions were saved last
 * saw the release before the first one with this list (0.6.0), so that one shows as new.
 */
export function seenVersion(saved: string | null, playedBefore: boolean): string {
  if (saved && /^\d+\.\d+\.\d+$/.test(saved)) return saved;
  return playedBefore ? '0.6.0' : VERSION;
}

/** `2026-11-26` as "26 Nov 2026" (fixed English months: no locale surprises). */
export function formatDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  return `${d} ${months[(m ?? 1) - 1] ?? ''} ${y}`;
}
