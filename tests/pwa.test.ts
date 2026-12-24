import { describe, expect, it } from 'vitest';
import viteConfig from '../vite.config.ts?raw';

interface Manifest {
  id: string;
  name: string;
  start_url: string;
  icons: unknown;
}
const files = import.meta.glob<string>('../public/*.webmanifest', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const load = (f: string) => JSON.parse(files[`../public/${f}`]) as Manifest;

describe('the installable apps', () => {
  const normal = load('manifest.webmanifest');
  const unlocked = load('manifest-unlocked.webmanifest');

  it('installs the unlocked game as its own app, opening unlocked', () => {
    const at = 'https://example.com/Driftwing/';
    // Browsers resolve an id against the origin, not the manifest's folder.
    const id = (m: Manifest) => new URL(m.id, new URL(at).origin).href;
    expect(id(unlocked)).not.toBe(id(normal));
    expect(unlocked.name).not.toBe(normal.name);
    expect(new URL(unlocked.start_url, at).searchParams.has('unlocked')).toBe(true);
    expect(new URL(normal.start_url, at).search).toBe('');
    expect(unlocked.icons).toEqual(normal.icons);
  });

  it('precaches every manifest, so both apps work offline', () => {
    expect(Object.keys(files)).toHaveLength(2);
    for (const f of Object.keys(files))
      expect(viteConfig).toContain(`'${f.replace('../public/', '')}'`);
  });
});
