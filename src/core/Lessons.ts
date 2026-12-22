import { Config } from './Config';
import type { SpeciesId } from '../player/Species';
import { trickFamily, type TrickKind } from '../player/Tricks';
import type { Taught } from './Settings';

/**
 * The trick lessons: which one a flight should teach, and its words for the controls in hand
 * (pure). Like the first-flight lessons, each is learned by doing it once and never shown again.
 *
 * A first flight has enough to learn, so rolls and dive-bombs wait for a later one. A bird whose
 * signature is a trick teaches it the first time it is flown, whatever the player knows already:
 * the same gesture does something new under its wings.
 */

/** The birds built round a trick, each with its own lesson. */
const SIGNATURE = {
  swallow: { trick: 'roll', does: 'The Swallow darts as it rolls' },
  falcon: { trick: 'dive', does: 'The Falcon lives to stoop' },
  kestrel: { trick: 'roll', does: 'The Kestrel climbs as it rolls' },
} as const;
type SignatureBird = keyof typeof SIGNATURE;

export type TrickLesson = 'roll' | 'dive' | SignatureBird;

/** How the player steers now: a finger dragging, on-screen buttons, or a desktop's devices. */
export type Controls = 'drag' | 'buttons' | 'keys' | 'mouse' | 'pad';

const isSignature = (id: SpeciesId): id is SignatureBird => Object.hasOwn(SIGNATURE, id);

/** The lesson due, or null. `returning`: the player could already steer when the flight began. */
export function nextTrickLesson(
  taught: Taught,
  bird: SpeciesId,
  returning: boolean,
): TrickLesson | null {
  if (isSignature(bird) && !taught[bird]) return bird;
  if (!returning) return null;
  return !taught.roll ? 'roll' : !taught.dive ? 'dive' : null;
}

/** The trick a lesson asks for. */
export const lessonTrick = (l: TrickLesson): 'roll' | 'dive' =>
  l === 'roll' || l === 'dive' ? l : SIGNATURE[l].trick;

/** What landing a trick on this bird teaches: the trick, and the bird's signature if it is that. */
export function lessonsLearned(kind: TrickKind, bird: SpeciesId): TrickLesson[] {
  const trick = trickFamily(kind) === 'dive' ? 'dive' : 'roll';
  return isSignature(bird) && SIGNATURE[bird].trick === trick ? [trick, bird] : [trick];
}

/** The gesture for a trick, in the words of the controls. */
function gesture(trick: 'roll' | 'dive', controls: Controls): string {
  // A dive is toward nose-down as steered, so an inverted stick flicks the other way.
  const down = Config.input.invertY ? 'up' : 'down';
  const roll = trick === 'roll';
  switch (controls) {
    case 'drag':
      return roll ? 'flick left or right' : `flick ${down} and hold`;
    case 'buttons':
    case 'keys':
      return roll ? 'double-tap ← or →' : `double-tap ${down === 'up' ? '↑' : '↓'} and hold`;
    case 'mouse':
      return roll ? 'right-click in a turn' : 'right-click in a dive and hold';
    case 'pad':
      return roll ? 'flick the stick sideways twice' : `flick the stick ${down} twice and hold`;
  }
}

/** The hint's text: two short lines at most on an upright phone. */
export function lessonText(l: TrickLesson, controls: Controls): string {
  const g = gesture(lessonTrick(l), controls);
  if (l !== 'roll' && l !== 'dive') return `${SIGNATURE[l].does}: ${g}`;
  return `${g[0].toUpperCase()}${g.slice(1)} to ${l === 'roll' ? 'roll' : 'dive-bomb'}`;
}
