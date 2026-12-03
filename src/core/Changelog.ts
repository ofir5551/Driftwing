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
      'Four new birds: Falcon (fast stoops), Kingfisher (deep dives), Owl (quiet glides) and Kestrel (rising rolls).',
      'Unique wing effects and calls for every bird, from Swallow mist wakes to Phoenix ember flares.',
      'Smoother flight on phones, with lighter audio and quieter menus.',
    ],
  },
  {
    version: '0.11.0',
    date: '2026-12-02',
    title: 'Dune Sea',
    items: [
      'New level: Dune Sea — golden-hour sand ridges, oases, caravans and buried ruins.',
      'Hot-air balloons to swing round, bounding gazelles, fennec foxes and passing falcons.',
      'Night falls with a silvered desert and the Milky Way overhead.',
      'Phoenix now unlocks after Dune Sea.',
      'Gentler off-screen beacon glow with a single arrow.',
    ],
  },
  {
    version: '0.10.0',
    date: '2026-12-01',
    title: 'Salt Mirror',
    items: [
      'New level: Salt Mirror — a vast salt flat reflecting the sky and stars.',
      'Fly past cactus islands, flamingos, salt heaps, a salt lodge and a rusting train.',
      'Phoenix now unlocks after Salt Mirror.',
    ],
  },
  {
    version: '0.9.3',
    date: '2026-11-30',
    title: 'Straight to the heart',
    items: [
      'Swirling wind updrafts appear much more often.',
      'In Eden, wisps now lead straight from stop to stop.',
      'Stronger off-screen beacon glow with an earlier double arrow.',
    ],
  },
  {
    version: '0.9.2',
    date: '2026-11-29',
    title: 'This way',
    items: ['A warm edge glow points toward off-screen beacons.'],
  },
  {
    version: '0.9.1',
    date: '2026-11-29',
    title: 'Updrafts',
    items: [
      'Fly into swirling wind columns to launch skyward (higher still as the Crane).',
      'Updrafts are rarer and clearly shaped as rising wind spirals.',
    ],
  },
  {
    version: '0.9.0',
    date: '2026-11-28',
    title: 'Maple Valley',
    items: [
      'New level: Maple Valley — autumn hills, red torii gates, pagodas and lantern-lit lakes.',
      'Geese in V-lines, wheeling crows, poled riverboats and hovering dragonflies.',
      'Riverside towns and thatched hamlets among harvested rice fields.',
      'Phoenix now unlocks after Maple Valley.',
    ],
  },
  {
    version: '0.8.0',
    date: '2026-11-27',
    title: 'A quieter title',
    items: [
      'Redesigned title screen: your bird stays centered with controls at the bottom.',
      'Swipe level cards to pick where to fly.',
      'Settings and What’s new now open from the title too.',
      'Compact bottom cards for Pause and Birds.',
      'Separate Music and Sound Effects toggles in Settings.',
    ],
  },
  {
    version: '0.7.1',
    date: '2026-11-27',
    title: 'A flock for every land',
    items: [
      'Each level keeps its own flock of birds you’ve met there.',
      'Cleaner app-install prompt that stops asking once installed.',
    ],
  },
  {
    version: '0.7.0',
    date: '2026-11-26',
    title: 'Journeys and a flock',
    items: [
      'Every level now has a beacon journey to a landmark.',
      'Meet a stray bird at journey’s end to grow your persistent flock.',
      'Glide inside the clouds in Sea of Clouds and underwater in Coral Atolls.',
      'Fly through lanterns to read hidden notes.',
      'Fullscreen at launch, offline app install and What’s new.',
    ],
  },
  {
    version: '0.6.0',
    date: '2026-11-18',
    title: 'Lived-in worlds',
    items: [
      'Every level now features villages, farms, boats, flocks and wildlife.',
      'Sun shadows, drifting cloud shadows, light shafts and grass.',
      'Tap to boost (loop removed) and smoother phone performance.',
      'New bridges and bayside road in Neon Bay; shifting clouds in Sea of Clouds.',
    ],
  },
  {
    version: '0.5.0',
    date: '2026-11-13',
    title: 'Lagoons and a ringed moon',
    items: [
      'New level: Coral Atolls — turquoise lagoons, palm islets and coral reefs.',
      'New level: Ringmoon Shallows — jade spires beneath a ringed giant.',
      'Hidden discoveries in every level.',
      'Calmer title, gentle first-flight hints and quieter HUD.',
      'Left-handed controls, swipeable levels and compact pause menu.',
    ],
  },
  {
    version: '0.4.0',
    date: '2026-11-11',
    title: 'Birds and the Sea of Clouds',
    items: [
      'New level: Sea of Clouds — granite spires above sunrise clouds.',
      'Choose your bird, plumage and wingtip trail.',
      'Three unlockable birds: Swallow, Crane and Phoenix.',
      'Installable offline app and winding wisp runs in Neon Bay.',
    ],
  },
  {
    version: '0.3.0',
    date: '2026-10-31',
    title: 'The journey',
    items: [
      'New level: Red Canyons — desert arches and mesas.',
      'Gather light across flights to unlock new places.',
      'New Rest summary card and painterly world visuals.',
    ],
  },
  {
    version: '0.2.0',
    date: '2026-10-24',
    title: 'City of Gold',
    items: [
      'New level: City of Gold — Jerusalem’s stone and hills.',
      'New touch steering options: D-pad, side arrows or split pads.',
    ],
  },
  {
    version: '0.1.0',
    date: '2026-10-16',
    title: 'First flight',
    items: [
      'Fly over the Highlands, Neon Bay, Jade River and Aurora Fjords.',
      'Barrel rolls, dive-bombs and lit lanterns.',
      'Fullscreen mode and two-finger boost.',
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
