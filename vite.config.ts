import { defineConfig, type Plugin } from 'vitest/config';

/** Files in public/ the service worker precaches with the build (Vite copies them as they are).
 *  Keep in step with public/: a listed file that is missing fails the worker's install. */
const PUBLIC_FILES = [
  'manifest.webmanifest',
  'manifest-unlocked.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'social.jpg',
];

/** Builds src/sw.ts to dist/sw.js, filled in with this build's file list and a version that
 *  changes whenever any file does. Hashed file names change with their content, and index.html
 *  is hashed by its text, so a new deploy always gets a new cache. */
function serviceWorker(): Plugin {
  return {
    name: 'driftwing-service-worker',
    apply: 'build',
    config: () => ({
      build: {
        rollupOptions: {
          input: { index: 'index.html', sw: 'src/sw.ts' },
          output: {
            // The worker must keep a fixed name at the root: its URL is how browsers find updates.
            entryFileNames: (chunk) => (chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js'),
          },
        },
      },
    }),
    // `post`: Vite's own HTML plugin emits index.html during generateBundle too.
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const worker = bundle['sw.js'];
        if (!worker || worker.type !== 'chunk') throw new Error('service worker chunk missing');
        let fingerprint = '';
        for (const f of Object.values(bundle)) {
          if (f.fileName === 'sw.js') continue;
          fingerprint += f.fileName;
          if (f.fileName === 'index.html' && f.type === 'asset') fingerprint += String(f.source);
        }
        const files = Object.keys(bundle)
          .filter((n) => n !== 'sw.js' && !n.endsWith('.map'))
          .concat(PUBLIC_FILES)
          .sort();
        worker.code = worker.code
          .replace('__DW_VERSION__', hash(fingerprint + files.join(',')))
          .replace('__DW_FILES__', files.join(','));
      },
    },
  };
}

/** Where players find the game: link previews need whole URLs, and the build's are relative. */
const SITE_URL = 'https://ofir5551.github.io/Driftwing/';

/** What a chat app or social site shows for a link to the game (the picture: scripts/social.mjs).
 *  The players' build only: a personal stage's link is its own (an invitation shouldn't arrive
 *  dressed as the game), and dev isn't for sharing. */
function linkPreview(): Plugin {
  const title = 'Driftwing';
  const text = 'Be a bird. Glide over painted worlds and gather the light. Free, in your browser.';
  const image = `${SITE_URL}social.jpg`;
  const og = (property: string, content: string) => ({
    tag: 'meta',
    attrs: { property, content },
  });
  let players = true;
  return {
    name: 'driftwing-link-preview',
    configResolved: ({ env }) => {
      players = !env.VITE_PERSONAL && !env.VITE_CHANNEL;
    },
    transformIndexHtml: () =>
      !players
        ? []
        : [
            og('og:type', 'website'),
            og('og:site_name', title),
            og('og:title', title),
            og('og:description', text),
            og('og:url', SITE_URL),
            og('og:image', image),
            og('og:image:width', '1200'),
            og('og:image:height', '630'),
            og('og:image:alt', 'A bird gliding over a painted landscape toward a trail of lights'),
            { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
          ],
  };
}

/** FNV-1a, 32 bit, as hex: enough to tell builds apart. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

// Relative base so the build works on GitHub Pages under /<repo>/ and from any static host.
export default defineConfig({
  base: './',
  plugins: [serviceWorker(), linkPreview()],
  // Eden's veiled photos (src/world/eden/photos/*.bin) are assets like any image.
  assetsInclude: ['**/*.bin'],
  build: { target: 'es2022', chunkSizeWarningLimit: 800 },
  // The bot-flight tests fly minutes of game time: slower CI machines need more than 5 s.
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60_000 },
});
