import { afterEach, describe, expect, it } from 'vitest';
import { Config } from '../src/core/Config';
import { lessonsLearned, lessonText, nextTrickLesson, type Controls } from '../src/core/Lessons';
import type { Taught } from '../src/core/Settings';

const none: Taught = {
  wisps: false,
  steer: false,
  boost: false,
  roll: false,
  dive: false,
  swallow: false,
  falcon: false,
  kestrel: false,
};
const all = Object.fromEntries(Object.keys(none).map((k) => [k, true])) as unknown as Taught;
afterEach(() => void (Config.input.invertY = false));

describe('trick lessons', () => {
  it('leave a first flight alone, then teach the roll before the dive-bomb', () => {
    expect(nextTrickLesson(none, 'tern', false)).toBeNull();
    expect(nextTrickLesson(none, 'tern', true)).toBe('roll');
    expect(nextTrickLesson({ ...none, roll: true }, 'tern', true)).toBe('dive');
    expect(nextTrickLesson({ ...none, roll: true, dive: true }, 'tern', true)).toBeNull();
  });

  it('teach a bird its own trick even to a player who knows them all', () => {
    const knows: Taught = { ...none, roll: true, dive: true };
    for (const bird of ['swallow', 'falcon', 'kestrel'] as const) {
      expect(nextTrickLesson(knows, bird, true)).toBe(bird);
      expect(nextTrickLesson(all, bird, true)).toBeNull();
    }
    for (const bird of ['tern', 'crane', 'kingfisher', 'owl', 'phoenix'] as const)
      expect(nextTrickLesson(knows, bird, true)).toBeNull();
  });

  it('are learned by landing the trick, a bird’s own only while flying it', () => {
    expect(lessonsLearned('rollL', 'tern')).toEqual(['roll']);
    expect(lessonsLearned('rollR', 'swallow')).toEqual(['roll', 'swallow']);
    expect(lessonsLearned('dive', 'swallow')).toEqual(['dive']);
    expect(lessonsLearned('dive', 'falcon')).toEqual(['dive', 'falcon']);
  });

  it('speak the language of the controls, and stay short enough for two lines on a phone', () => {
    expect(lessonText('roll', 'drag')).toBe('Flick left or right to roll');
    expect(lessonText('dive', 'keys')).toBe('Double-tap ↓ and hold to dive-bomb');
    expect(lessonText('swallow', 'drag')).toBe(
      'The Swallow darts as it rolls: flick left or right',
    );
    for (const c of ['drag', 'buttons', 'keys', 'mouse', 'pad'] as Controls[])
      for (const l of ['roll', 'dive', 'swallow', 'falcon', 'kestrel'] as const)
        // On-screen controls are the narrow case: the notes' own limit (LanternNotes.NOTE_MAX).
        if (c === 'drag' || c === 'buttons') expect(lessonText(l, c).length).toBeLessThan(66);
  });

  it('follow an inverted climb and dive', () => {
    Config.input.invertY = true;
    expect(lessonText('dive', 'drag')).toBe('Flick up and hold to dive-bomb');
  });
});
