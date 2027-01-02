/**
 * What's new, for players: every release that changed something a player can see or feel,
 * newest first. The first entry's version is the game's version (package.json must match; a
 * test checks). Pure: Settings saves the last version a player has seen, the Menu draws it.
 *
 * Adding to it (see CLAUDE.md): a player-facing change adds a line to the top entry while that
 * version is unreleased on `main`; once it has shipped, start a new entry above it and bump
 * package.json (minor for something new to fly or see, patch for fixes and small tweaks).
 * Write for players, in the game's voice: what they will notice, not how it was built.
 * Prefix every item with one of `Feature: `, `Design: `, `Performance: `, or `Bug fix: `.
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
    version: '0.22.0',
    date: '2027-01-02',
    title: 'Worlds Ajar',
    items: [
      'Feature: New level — Worlds Ajar, four worlds over the same hills, and great rings of stone that stand open between them. Look through a ring and you see another world; fly through, and you are in it.',
      'Feature: A green morning, a drowned sunset sea, a night of glowing mushrooms and a land of snow under the northern lights. The villages stand in the same places in all four, but nobody builds them alike.',
      'Feature: Each way through a ring leads somewhere else: from the front on to the next world, from behind back to the last. Some rings lie flat in the sky, with a hole to rise or fall through.',
      'Feature: Every world plays the same tune on its own instrument: harp, marimba, electric piano and music box. Near a ring you can hear the world behind it.',
    ],
  },
  {
    version: '0.21.0',
    date: '2027-01-02',
    title: 'Hollow Sky',
    items: [
      'Feature: New level — Hollow Sky, a green valley rolled up into a tube. The rivers run up the sides and meet over your head, and there are villages where the stars should be.',
      'Feature: The higher you climb, the less you weigh. Go on up through the middle and the world turns over: what was your sky is the ground, and you are gliding down to it.',
      'Feature: Great pearls of water hang in the middle on a thread of light. Fly through one and it rains outward on every side, a rainbow closes into a full ring, and the whole valley round you comes into flower for the rest of your flight.',
      'Feature: The music is played on a thumb piano, and every tune is answered upside down from overhead.',
    ],
  },
  {
    version: '0.20.0',
    date: '2027-01-02',
    title: 'Patchwork Year',
    items: [
      'Feature: New level — Patchwork Year, a country sewn from felt and wool, where the compass is a calendar. Spring lies ahead, summer to your right, autumn behind you and winter to your left: turn, and the seasons turn with you.',
      'Feature: Great wooden spools stand over the land. Pass close and your thread catches and takes you round: one lap winds on a whole year, a colour and a rising note for every month, and then the spool bursts into a tree with all four seasons in it and tosses you up. Steer away to slip the thread.',
      'Feature: The land sews itself up in gold thread around every tree you finish, and after dark it glows.',
      'Feature: The music changes key with the season you fly into, played on a hammered dulcimer. And there is a cat.',
    ],
  },
  {
    version: '0.19.0',
    date: '2026-12-31',
    title: 'Unpainted Valley',
    items: [
      'Feature: New level — Unpainted Valley, a country folded out of white paper, and you are the brush. Colour runs off your wings wherever you fly, and trees, houses and tulips unfold as it reaches them.',
      'Feature: Six kinds of great paper flowers sleep there. Fly over one and it bursts open, tosses you up and leaves a mark of its own: a sunflower throws rays, a cornflower ripples, a poppy sheds petals of paint, and a bellflower’s cranes wind it out in a spiral. Your wings carry the colour on. Roll to fling paint wide, or pull out of a dive for one big splash.',
      'Feature: Rest, and your flight unfolds as a picture seen from above: your trail, and every flower you woke. Press and hold it to keep it.',
      'Feature: Paper cranes wake and fly with you, updrafts are spinning paper streamers, the stars hang on threads, and every flight starts on a fresh sheet, so no two pictures are the same.',
    ],
  },
  {
    version: '0.18.0',
    date: '2026-12-30',
    title: 'Whalesong Deep',
    items: [
      'Feature: New level — Whalesong Deep, under the sea: glide over coral reefs, through forests of kelp and down into the dark, where jellyfish and lantern corals light the way and the whales sing. Fly up hard at the surface and you leap right out of the water.',
      'Feature: Down there you swim: every wingbeat is a long stroke that glides away slowly, you climb and dive as steeply as you like, and with your hands off you drift toward the light. Slip into a current and it carries you along the reef walls and through the arches until you steer out.',
      'Feature: Every bird takes a shimmering bubble of air down with it. It trembles as you swim, bursts when you leap out and gathers again as you dive back in. The deeper you go, the brighter your wings glow, and your flock’s with them.',
    ],
  },
  {
    version: '0.17.0',
    date: '2026-12-29',
    title: 'Quiet Orbit',
    items: [
      'Feature: New level — Quiet Orbit, high above the Earth: fly far faster in the thin air, climb and dive far more steeply than anywhere else, glide through turning garden rings, down a river of ice, and on down to skim the northern lights.',
      'Feature: Up there, little moons take the place of updrafts: pass close and one catches you into orbit. Circle over its cottages and sheep as long as you like, then steer away and it flings you on, harder with every lap.',
    ],
  },
  {
    version: '0.16.1',
    date: '2026-12-24',
    title: 'A fuller forest',
    items: [
      'Design: The bayou’s forest stands whole to the horizon: every crown keeps its shape as you glide up to it, moss and all, and the farthest trees rise softly out of the haze.',
    ],
  },
  {
    version: '0.16.0',
    date: '2026-12-24',
    title: 'Firefly Bayou',
    items: [
      'Feature: New level — Firefly Bayou, a moonlit swamp: glide low down winding channels under moss-hung cypress and oak, past lit cabins on their docks, out over black lakes to the Old Cypress and sunk paddle steamers, with fireflies everywhere after dark.',
      'Feature: Learn to roll and dive-bomb with a gentle hint in flight, and what the Swallow, Falcon and Kestrel each do with it.',
      'Design: The Rest card opens with the place you flew, where you journeyed and who joined you.',
      'Design: The last worlds of the journey open one at a time, with room to enjoy each.',
      'Design: New flyers take to the air first; the fullscreen card waits until they land.',
      'Performance: Opens in about half the download, behind a painted sky while it loads.',
    ],
  },
  {
    version: '0.15.0',
    date: '2026-12-08',
    title: 'Glacier Shelf',
    items: [
      'Feature: New level — Glacier Shelf, blue ice under the midnight sun: rifts between ice cliffs, arches to thread, icebergs and whales, and sundogs round a sun that never sets.',
      'Feature: The Glacier Shelf comes alive: meltwater lakes and streams pouring off the cliffs, leaning seracs, sled tracks out to field camps, an icebreaker and an old frozen ship, cliffs calving into the sea with a boom, penguins porpoising and tobogganing, orcas, and snow petrels that fly alongside you.',
    ],
  },
  {
    version: '0.14.0',
    date: '2026-12-06',
    title: 'Ivy City',
    items: [
      'Feature: New level — Ivy City, a quiet city the forest took back: flooded avenues, ivy towers, fallen highways and fireflies after dark.',
    ],
  },
  {
    version: '0.13.0',
    date: '2026-12-06',
    title: 'Storm Coast',
    items: [
      'Feature: New level — Storm Coast, towering sea cliffs, lightning squalls and waves bursting up the walls.',
    ],
  },
  {
    version: '0.12.0',
    date: '2026-12-03',
    title: 'Four new wings',
    items: [
      'Feature: Four new birds — Falcon (fast stoops), Kingfisher (deep dives), Owl (quiet glides) and Kestrel (rising rolls).',
      'Design: Unique wing effects and calls for every bird, from Swallow mist wakes to Phoenix ember flares.',
      'Performance: Smoother flight on phones, with lighter audio and quieter menus.',
      'Bug fix: Switching places quickly on the title no longer gets stuck on a blank screen.',
    ],
  },
  {
    version: '0.11.0',
    date: '2026-12-02',
    title: 'Dune Sea',
    items: [
      'Feature: New level — Dune Sea, with golden-hour sand ridges, oases, caravans and buried ruins.',
      'Design: Hot-air balloons to swing round, bounding gazelles, fennec foxes and passing falcons.',
      'Design: Night falls with a silvered desert and the Milky Way overhead.',
      'Design: Phoenix now unlocks after Dune Sea.',
      'Design: Gentler off-screen beacon glow with a single arrow.',
    ],
  },
  {
    version: '0.10.0',
    date: '2026-12-01',
    title: 'Salt Mirror',
    items: [
      'Feature: New level — Salt Mirror, a vast salt flat reflecting the sky and stars.',
      'Design: Fly past cactus islands, flamingos, salt heaps, a salt lodge and a rusting train.',
      'Design: Phoenix now unlocks after Salt Mirror.',
    ],
  },
  {
    version: '0.9.3',
    date: '2026-11-30',
    title: 'Straight to the heart',
    items: [
      'Design: Swirling wind updrafts appear much more often.',
      'Design: In Eden, wisps now lead straight from stop to stop.',
      'Design: Stronger off-screen beacon glow with an earlier double arrow.',
    ],
  },
  {
    version: '0.9.2',
    date: '2026-11-29',
    title: 'This way',
    items: ['Feature: A warm edge glow points toward off-screen beacons.'],
  },
  {
    version: '0.9.1',
    date: '2026-11-29',
    title: 'Updrafts',
    items: [
      'Feature: Fly into swirling wind columns to launch skyward (higher still as the Crane).',
      'Design: Updrafts are rarer and clearly shaped as rising wind spirals.',
    ],
  },
  {
    version: '0.9.0',
    date: '2026-11-28',
    title: 'Maple Valley',
    items: [
      'Feature: New level — Maple Valley, with autumn hills, red torii gates, pagodas and lantern-lit lakes.',
      'Design: Geese in V-lines, wheeling crows, poled riverboats and hovering dragonflies.',
      'Design: Riverside towns and thatched hamlets among harvested rice fields.',
      'Design: Phoenix now unlocks after Maple Valley.',
    ],
  },
  {
    version: '0.8.0',
    date: '2026-11-27',
    title: 'A quieter title',
    items: [
      'Design: Redesigned title screen — your bird stays centered with controls at the bottom.',
      'Feature: Swipe level cards to pick where to fly.',
      'Design: Settings and What’s new now open from the title too.',
      'Design: Compact bottom cards for Pause and Birds.',
      'Feature: Separate Music and Sound Effects toggles in Settings.',
    ],
  },
  {
    version: '0.7.1',
    date: '2026-11-27',
    title: 'A flock for every land',
    items: [
      'Feature: Each level keeps its own flock of birds you’ve met there.',
      'Design: Cleaner app-install prompt that stops asking once installed.',
    ],
  },
  {
    version: '0.7.0',
    date: '2026-11-26',
    title: 'Journeys and a flock',
    items: [
      'Feature: Every level now has a beacon journey to a landmark.',
      'Feature: Meet a stray bird at journey’s end to grow your persistent flock.',
      'Feature: Glide inside the clouds in Sea of Clouds and underwater in Coral Atolls.',
      'Feature: Fly through lanterns to read hidden notes.',
      'Feature: Fullscreen at launch, offline app install and What’s new.',
    ],
  },
  {
    version: '0.6.0',
    date: '2026-11-18',
    title: 'Lived-in worlds',
    items: [
      'Design: Every level now features villages, farms, boats, flocks and wildlife.',
      'Design: Sun shadows, drifting cloud shadows, light shafts and grass.',
      'Design: Tap to boost (loop removed).',
      'Performance: Smoother phone performance.',
      'Design: New bridges and bayside road in Neon Bay; shifting clouds in Sea of Clouds.',
    ],
  },
  {
    version: '0.5.0',
    date: '2026-11-13',
    title: 'Lagoons and a ringed moon',
    items: [
      'Feature: New level — Coral Atolls, with turquoise lagoons, palm islets and coral reefs.',
      'Feature: New level — Ringmoon Shallows, with jade spires beneath a ringed giant.',
      'Feature: Hidden discoveries in every level.',
      'Design: Calmer title, gentle first-flight hints and quieter HUD.',
      'Feature: Left-handed controls, swipeable levels and compact pause menu.',
    ],
  },
  {
    version: '0.4.0',
    date: '2026-11-11',
    title: 'Birds and the Sea of Clouds',
    items: [
      'Feature: New level — Sea of Clouds, with granite spires above sunrise clouds.',
      'Feature: Choose your bird, plumage and wingtip trail.',
      'Feature: Three unlockable birds — Swallow, Crane and Phoenix.',
      'Feature: Installable offline app and winding wisp runs in Neon Bay.',
    ],
  },
  {
    version: '0.3.0',
    date: '2026-10-31',
    title: 'The journey',
    items: [
      'Feature: New level — Red Canyons, with desert arches and mesas.',
      'Feature: Gather light across flights to unlock new places.',
      'Design: New Rest summary card and painterly world visuals.',
    ],
  },
  {
    version: '0.2.0',
    date: '2026-10-24',
    title: 'City of Gold',
    items: [
      'Feature: New level — City of Gold, with Jerusalem’s stone and hills.',
      'Feature: New touch steering options — D-pad, side arrows or split pads.',
    ],
  },
  {
    version: '0.1.0',
    date: '2026-10-16',
    title: 'First flight',
    items: [
      'Feature: Fly over the Highlands, Neon Bay, Jade River and Aurora Fjords.',
      'Feature: Barrel rolls, dive-bombs and lit lanterns.',
      'Feature: Fullscreen mode and two-finger boost.',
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
