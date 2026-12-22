// The picture a shared link shows (public/social.jpg, 1200x630): the bird over a level, with the
// title. Needs a running server: node scripts/social.mjs [baseUrl] [query] [waitMs] [out]
// The query picks the view: any level and time of day. Re-run it after a change of look.
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5173/';
const query = process.argv[3] ?? '?autopilot&quality=high&level=highlands&time=0.06';
const wait = Number(process.argv[4] ?? 9000);
const out = process.argv[5] ?? 'public/social.jpg';

const b = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
await p.goto(base + query);
await p.waitForTimeout(wait);
await p.addStyleTag({
  content: `#ui > * { visibility: hidden !important; }
    #social { position: fixed; inset: 0; z-index: 20; text-align: center; color: #fffaf0;
      padding-top: 62px; font: italic 116px/1 Georgia, 'Palatino Linotype', serif;
      text-shadow: 0 2px 26px rgba(60, 40, 80, 0.55); }
    #social span { display: block; margin-top: 16px; letter-spacing: 0.06em;
      font: 30px/1.2 'Trebuchet MS', 'Segoe UI', system-ui, sans-serif; }`,
});
await p.evaluate(() => {
  const el = document.createElement('div');
  el.id = 'social';
  el.innerHTML = 'Driftwing<span>Glide. Gather the light. Breathe.</span>';
  document.body.appendChild(el);
});
await p.waitForTimeout(300);
await p.screenshot({ path: out, type: 'jpeg', quality: 84 });
await b.close();
