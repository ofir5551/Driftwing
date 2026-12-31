import { DEV_CHANNEL, PERSONAL_CHANNEL } from './core/channel';
import './ui/styles.css';
import { Game } from './core/Game';
import { Gameplay } from './core/Gameplay';
import { Config } from './core/Config';
import { seenVersion, VERSION } from './core/Changelog';
import { Journey, parseJourney, type Unlock } from './core/Journey';
import {
  lessonsLearned,
  lessonText,
  lessonTrick,
  nextTrickLesson,
  type Controls,
} from './core/Lessons';
import {
  loadBest,
  loadJourney,
  loadSeenVersion,
  loadSettings,
  saveBest,
  saveJourney,
  saveSeenVersion,
  saveSettings,
  type Settings,
} from './core/Settings';
import { GameAudio } from './audio/GameAudio';
import { isFlyable, isLevelId, LEVEL_LIST, LEVELS, PERSONAL_LEVEL } from './levels';
import type { LevelBuilder, LevelId } from './levels/World';
import type { TimeOfDay } from './world/DayCycle';
import { Menu, type MenuHandlers } from './ui/Menu';
import { FullscreenPrompt } from './ui/FullscreenPrompt';
import { DEFAULT_PLUMAGE, plumageDef } from './player/Plumage';
import { DEFAULT_TRAIL, trailDef } from './fx/TrailStyle';
import { DEFAULT_SPECIES, speciesDef } from './player/Species';
import { applyUpdate, installAsUnlocked, registerServiceWorker, updateReady } from './pwa';
import { findName } from './world/Discoveries';
import { PhotoCard } from './ui/PhotoCard';
import { edenPhoto, photoUrl } from './world/eden/photos';
import { browserAnalytics, type Analytics, type Props } from './core/Analytics';
import { isStandalone, platform } from './ui/Fullscreen';

const params = new URLSearchParams(location.search);
const app = document.getElementById('app')!;
const ui = document.createElement('div');
ui.id = 'ui';
document.body.appendChild(ui);

// Read before anything is saved this visit: whether anything was stored tells a returning player.
const seen = loadSeenVersion();
const settings = loadSettings();
// The journey (lifetime light). `?autopilot` never earns (the bot would fill it), and
// `?journey=N` starts a throwaway journey at N light that is never saved. The dev channel
// always flies a throwaway journey (light from `?journey=N`, 0 by default). A personal channel
// (e.g. a wedding invitation) has no journey at all: nothing earned, nothing unlocked.
const earns = !params.has('autopilot') && !PERSONAL_CHANNEL;
const testLight = params.get('journey') ?? (DEV_CHANNEL || PERSONAL_CHANNEL ? '0' : null);
const keepsJourney = earns && testLight === null;
const journey =
  testLight === null
    ? new Journey(loadJourney())
    : new Journey(parseJourney({ light: Number(testLight) }));
// `?unlocked` opens every level, plumage and trail for this session without granting (or
// saving) anything; the dev channel always does.
journey.allOpen = DEV_CHANNEL || params.has('unlocked');
// The players' game opened with `?unlocked`: it says so on the title, and installs as its own app.
const unlockedGame = params.has('unlocked') && !DEV_CHANNEL && !PERSONAL_CHANNEL;
if (unlockedGame) {
  document.title = 'Driftwing Unlocked';
  installAsUnlocked();
}
if (DEV_CHANNEL) {
  // A quiet corner label, so the dev build is never mistaken for the players' one.
  const tag = document.createElement('div');
  tag.className = 'dev-tag';
  tag.textContent = 'DEV';
  document.title = 'Driftwing DEV';
  document.body.appendChild(tag);
}
// Levels flown before the journey existed stay open whatever the light.
if (testLight === null) for (const l of LEVEL_LIST) if (loadBest(l.id) > 0) journey.grant(l.id);
// The last level picked, unless it is still locked (picked, never flown, before levels had
// locks). `?level=` opens any level for development without unlocking it.
// A personal stage is never flown in the players' game (one picked on an older build included).
if (!journey.isLevelOpen(settings.level) || !isFlyable(settings.level))
  settings.level = 'highlands';
const urlLevel = params.get('level');
// A personal channel only ever flies its own stage.
if (PERSONAL_LEVEL?.personal) {
  document.body.classList.add('personal-channel');
  document.title = PERSONAL_LEVEL.personal.pageTitle;
}
let firstLevel: LevelId = PERSONAL_LEVEL
  ? PERSONAL_LEVEL.id
  : isLevelId(urlLevel) && isFlyable(urlLevel)
    ? urlLevel
    : settings.level;
// Each level's code comes on demand. One that can't be fetched (no signal, and not cached yet)
// falls back to the Highlands, which are always here, rather than a game that never opens.
let firstBuild: LevelBuilder;
try {
  firstBuild = await LEVELS[firstLevel].load();
} catch (e) {
  if (PERSONAL_CHANNEL) throw e; // its own stage or nothing: index.html says it couldn't open
  firstLevel = 'highlands';
  firstBuild = await LEVELS[firstLevel].load();
}
const game = new Game(app, ui, firstLevel, firstBuild, settings.timeOfDay, settings.quality);
const gameplay = new Gameplay(game, ui);
// The flock flies from the start (the title's backdrop too). `?flock=N` shows N birds for
// screenshots without touching the save.
const testFlock = params.get('flock');
gameplay.flock.setBirds(
  testFlock === null
    ? journey.flockOf(game.level.id)
    : Array.from({ length: Math.max(0, Math.floor(Number(testFlock)) || 0) }, (_, i) => i % 8),
);
const audio = new GameAudio(game, gameplay.progress);
// A find already made is never made again (in any session that keeps the journey).
gameplay.discoveries.known = (id) => journey.hasFound(id);
/** A level's best; one only open because of `?unlocked` keeps its own, so it never unlocks. */
const bestOf = (id: LevelId) => loadBest(id, journey.isVisit(id));
gameplay.progress.best = bestOf(game.level.id);
audio.setStyle(game.level.music);

/** Dresses the bird from the Aviary picks; a pick whose milestone is not open (a `?journey=`
 *  or `?unlocked` session picked it) falls back to the default without forgetting it. */
function dress(): void {
  const b = speciesDef(settings.species);
  game.setSpecies(journey.isOpen(b.unlock) ? b : speciesDef(DEFAULT_SPECIES));
  audio.setSpecies(game.species.id);
  gameplay.syncSpecies();
  const p = plumageDef(settings.plumage);
  const t = trailDef(settings.trail);
  const worn = journey.isOpen(p.unlock) ? p : plumageDef(DEFAULT_PLUMAGE);
  game.bird.setPlumage(worn.colors, worn.glow ?? 0);
  gameplay.setTrail(journey.isOpen(t.unlock) ? t : trailDef(DEFAULT_TRAIL));
}
dress();

// Anonymous play stats (core/Analytics.ts): only the players' build, served, flown by a person.
// The dev channel, personal stages, the autopilot, automated browsers, a local server and the
// test URL flags never send anything, so the numbers are players' flights alone.
const TEST_FLAGS = ['autopilot', 'journey', 'unlocked', 'flock', 'debug'];
const tracked =
  import.meta.env.PROD &&
  !DEV_CHANNEL &&
  !PERSONAL_CHANNEL &&
  !navigator.webdriver &&
  !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) &&
  !TEST_FLAGS.some((f) => params.has(f));
function deviceKind(): 'phone' | 'tablet' | 'desktop' {
  if (!matchMedia('(pointer: coarse)').matches) return 'desktop';
  return Math.min(screen.width, screen.height) < 600 ? 'phone' : 'tablet';
}
const analytics: Analytics | null = tracked
  ? browserAnalytics(() => ({
      version: VERSION,
      light: journey.light,
      platform: platform(),
      device: deviceKind(),
      installed: isStandalone(),
    }))
  : null;
const track = (event: string, props?: Props) => analytics?.track(event, props);

let bankTimer = 0;

function bankJourney(): void {
  bankTimer = 0;
  if (!keepsJourney || !journey.dirty) return;
  saveJourney(journey.toData());
  journey.dirty = false;
}

function earn(amount: number): void {
  if (!earns) return;
  const opened = journey.earn(amount);
  if (opened.length > 0) announce(opened);
}

function announce(opened: readonly Unlock[]): void {
  const names = opened.map((u) => u.name);
  for (const u of opened) track('unlock', { item: u.id, kind: u.kind });
  gameplay.hud.notice(`✧ ${names.join(' · ')} unlocked`);
  game.events.emit('unlock', { names });
  bankJourney(); // an unlock is worth saving at once
}

const veil = document.createElement('div');
veil.className = 'veil';
ui.appendChild(veil);

function applySettings(s: Settings): void {
  audio.engine.setVolume(s.volume);
  audio.engine.setMusic(s.music);
  audio.engine.setSfx(s.sfx);
  Config.input.invertY = s.invertY;
  game.input.touch.setScheme(s.touchSteer);
  game.input.touch.setLeftHanded(s.leftHanded);
  if (!params.has('quality')) {
    game.autoQuality = s.quality === 'auto';
    if (s.quality !== 'auto' && s.quality !== game.quality) game.setQuality(s.quality);
  }
  saveSettings(s);
}

/** Saves the best score and the journey. */
function persist(): void {
  const id = game.level.id;
  if (gameplay.progress.best > bestOf(id))
    saveBest(id, gameplay.progress.best, journey.isVisit(id));
  bankJourney();
}

let switching = false;
/** How long the veil takes to cover the screen (matches the .veil opacity transition). */
const VEIL_MS = 380;
/** Fade to a veil, rebuild the world for the new level behind it, fade back in. */
function switchLevel(id: LevelId): void {
  if (PERSONAL_CHANNEL || switching || id === game.level.id) return;
  if (!journey.isLevelOpen(id) || !isFlyable(id)) return;
  switching = true;
  persist();
  veil.classList.add('show');
  // The level's code is fetched while the veil closes, so it rarely adds to the wait.
  const covered = new Promise((r) => setTimeout(r, VEIL_MS));
  void Promise.all([LEVELS[id].load().catch(() => null), covered]).then(([build]) => {
    try {
      if (!build) {
        // No signal and not cached yet: the cards go back to the level still flying here.
        menu.showStart(gameplay.progress.best, game.level.id);
        return;
      }
      game.setLevel(id, build);
      audio.setStyle(game.level.music);
      gameplay.progress.best = bestOf(id);
      // Each level keeps its own flock: the birds gathered here wait here.
      if (testFlock === null) gameplay.flock.setBirds(journey.flockOf(id));
      settings.level = id;
      saveSettings(settings);
      track('level_pick', { level: id });
      menu.showStart(gameplay.progress.best, id);
    } finally {
      veil.classList.remove('show');
      switching = false;
    }
  });
}

/** A personal channel's last word, after its last arrival's card: s left before it shows (-1: not due),
 *  and whether it has been shown this visit (once is enough). */
let finaleIn = -1;
let finaleShown = false;

let playTime = 0;
/** A flight is under way for the stats (from Play until Rest, the title or the page closing). */
let flightOpen = false;

function flightProps(how: 'rest' | 'title' | 'closed' | 'restart'): Props {
  const p = gameplay.progress;
  return {
    how,
    level: game.level.id,
    bird: game.species.id,
    seconds: Math.round(playTime),
    wisps: p.count,
    lanterns: p.reached,
    tricks: p.tricks,
    score: p.score,
    journeys: gameplay.destinations.reachedNames.length,
    finds: journey.flightFinds.length,
    light_earned: journey.flightLight,
  };
}

/** Sends the flight's end once (a flight left by closing the page ends as 'closed'). */
function endFlight(how: 'rest' | 'title' | 'closed' | 'restart'): void {
  if (!flightOpen) return;
  flightOpen = false;
  analytics?.holdFlight(null);
  track('flight_end', flightProps(how));
}
/** The level's saved best when the flight began (so the Rest card can say "a new best"). */
let bestBefore = 0;

// First-flight lessons (Config.hints): each is learned by doing it once and saved, so a
// returning player flies without a word. Steering comes first; boosting only once steering is
// known, and never twice in a flight. A save from before lessons were kept: light means the
// player has already gathered wisps and steered to them.
if (journey.light > 0) settings.taught.wisps = settings.taught.steer = true;
let steerTime = 0;
/** Play time at which steering was learned this flight (-1: known before, or not yet). */
let steerLearnedAt = -1;
let steerHinted = false;
let boostHinted = false;
let trickHinted = false;
/** The player could already steer when this flight began: ready for a trick. */
let returning = false;
function learn(lesson: keyof Settings['taught']): void {
  if (settings.taught[lesson]) return;
  settings.taught[lesson] = true;
  if (earns) saveSettings(settings); // the autopilot teaches nobody
}
const isTouch = () => document.body.classList.contains('touch');
const steerHint = () =>
  !isTouch()
    ? 'Move the pointer to steer'
    : settings.touchSteer === 'drag'
      ? 'Slide your finger to steer'
      : 'Use the arrows to steer';
const flapHint = () =>
  !isTouch()
    ? 'Hold Space or click to boost'
    : settings.touchSteer !== 'drag'
      ? 'Tap Boost to flap'
      : 'Keep tapping the screen to boost';

/** What the player is steering with, for the trick hints' words. */
const controls = (): Controls => {
  const d = game.input.device;
  if (d !== 'touch' && !isTouch()) return d;
  return settings.touchSteer === 'drag' ? 'drag' : 'buttons';
};

const handlers: MenuHandlers = {
  play() {
    if (switching) return;
    audio.unlock(); // Play is the user gesture that lets the browser start audio
    endFlight('restart');
    applySettings(settings);
    gameplay.progress.reset();
    journey.newFlight();
    gameplay.discoveries.restart();
    gameplay.newFlight();
    bestBefore = bestOf(game.level.id);
    game.setMode('playing');
    gameplay.hud.visible = true;
    menu.showPlaying();
    playTime = 0;
    steerTime = 0;
    steerLearnedAt = -1;
    steerHinted = boostHinted = trickHinted = false;
    returning = settings.taught.steer;
    if (!settings.taught.wisps) gameplay.hud.toast('Follow the wisps', 3);
    flightOpen = true;
    analytics?.newFlight();
    track('flight_start', {
      level: game.level.id,
      bird: game.species.id,
      plumage: settings.plumage,
      trail: settings.trail,
      time_of_day: settings.timeOfDay,
    });
  },
  rest() {
    if (game.mode !== 'paused') return;
    finaleIn = -1;
    persist();
    const p = gameplay.progress;
    // The bot takes the bird on, so it keeps gliding behind the card (the title's backdrop flight).
    game.setMode('menu');
    document.body.classList.remove('paused');
    gameplay.hud.visible = false;
    gameplay.hud.clearMessages(); // unlock notices still waiting are on the card instead
    photoCard.hide();
    endFlight('rest');
    gameplay.endFlight();
    const picture = game.world.picture?.() ?? null;
    menu.showRest(
      {
        picture,
        level: game.level.name,
        wisps: p.count,
        lanterns: p.reached,
        tricks: p.tricks,
        score: p.score,
        best: p.best,
        newBest: p.score > bestBefore,
        first: bestBefore <= 0,
        seconds: playTime,
        finds: journey.flightFinds.map(findName),
        reached: [...gameplay.destinations.reachedNames],
        flock: earns
          ? journey.flockOf(game.level.id).length
          : gameplay.destinations.reachedNames.length,
      },
      journey.unrevealed(),
    );
    journey.reveal();
    bankJourney();
  },
  keepFlying() {
    handlers.play();
  },
  pause() {
    if (game.mode !== 'playing') return;
    game.setMode('paused');
    document.body.classList.add('paused');
    const p = gameplay.progress;
    menu.showPause(p.score, p.best, p.count);
    persist();
  },
  resume() {
    if (game.mode !== 'paused') return;
    audio.unlock();
    game.setMode('playing');
    document.body.classList.remove('paused');
    menu.showPlaying();
  },
  change: applySettings,
  newsSeen: () => {
    saveSeenVersion(VERSION);
    track('whats_new');
  },
  selectLevel: switchLevel,
  isNewLevel: (id) => id !== 'highlands' && bestOf(id) <= 0,
  selectTime(t: TimeOfDay) {
    settings.timeOfDay = t;
    game.setTimeOfDay(t);
    saveSettings(settings);
  },
  selectSpecies(id) {
    const b = speciesDef(id);
    if (!journey.isOpen(b.unlock)) return;
    settings.species = id;
    settings.plumage = b.plumage; // a new bird arrives in its own feathers
    saveSettings(settings);
    dress();
    track('bird_pick', { bird: id });
  },
  selectPlumage(id) {
    if (!journey.isOpen(plumageDef(id).unlock)) return;
    settings.plumage = id;
    saveSettings(settings);
    dress();
  },
  selectTrail(id) {
    if (!journey.isOpen(trailDef(id).unlock)) return;
    settings.trail = id;
    saveSettings(settings);
    dress();
  },
  aviary(open) {
    // The bot's glide is lazy, so the trail would barely show: hold it visible while picking.
    gameplay.trailPreview = open ? Config.aviary.trailPreview : 0;
  },
  toTitle() {
    if (game.mode === 'playing' || switching) return; // from the pause menu or the Rest card
    endFlight('title');
    switching = true;
    finaleIn = -1;
    persist();
    // Veil the cut: the frozen pause (or the Rest card's glide) would otherwise snap to the title.
    veil.classList.add('show');
    setTimeout(() => {
      try {
        // Resumed (or restarted) behind the veil: the title is no longer wanted.
        if (game.mode !== 'playing') {
          game.setMode('menu');
          document.body.classList.remove('paused');
          gameplay.hud.visible = false;
          gameplay.endFlight();
          menu.showStart(gameplay.progress.best, game.level.id);
          askFullscreen();
        }
      } finally {
        veil.classList.remove('show');
        switching = false;
        updateIfCalm();
      }
    }, VEIL_MS);
  },
};
const menu = new Menu(
  ui,
  settings,
  journey,
  handlers,
  seenVersion(seen.saved, seen.playedBefore),
  unlockedGame,
);
// A first visit has nothing to announce: remember this version as seen straight away.
if (seen.saved === null && !seen.playedBefore) saveSeenVersion(VERSION);

// The bot flaps on the title too: only the player's own flaps teach boosting.
game.events.on('flap', () => game.mode === 'playing' && learn('boost'));
// These only fire while playing (the attract flight doesn't score).
game.events.on('wisp', () => {
  learn('wisps');
  earn(Config.journey.wisp);
});
game.events.on('lanternReached', () => earn(Config.journey.lantern));
game.events.on('trick', (e) => {
  for (const lesson of lessonsLearned(e.kind, game.species.id)) learn(lesson);
  earn(Config.journey.trick);
});
game.events.on('discovery', (e) => {
  if (!earns || !journey.discover(e.id)) return;
  track('discovery', { find: e.id, level: game.level.id });
  earn(Config.discoveries.light);
  bankJourney(); // a find is worth saving at once
});
const photoCard = new PhotoCard(ui);
game.onFrame((dt) => photoCard.update(dt));
game.events.on('arrival', (e) => {
  track('arrival', { level: game.level.id, place: e.name });
  // Eden's stops each keep a photo: shown as a card as the bird arrives.
  const photo = edenPhoto(e.id);
  if (photo)
    void photoUrl(photo).then((url) =>
      photoCard.show(
        url,
        photo.caption,
        // An invitation has more to read: it stays up longer.
        photo.tall ? Config.eden.inviteSeconds : Config.eden.cardSeconds,
        photo.date,
        photo.tall,
      ),
    );
  if (earns && e.tint >= 0) {
    journey.joinFlock(game.level.id, e.tint);
    // A level's first bird says what the flock is; after that, seeing one join says it.
    if (journey.flockOf(game.level.id).length === 1) gameplay.hud.notice('A bird joins your flock');
  }
  earn(Config.destinations.light);
  bankJourney(); // a journey's end is worth saving at once
  // A personal stage's end: once its card has had its time, the full game is offered.
  const p = PERSONAL_LEVEL?.personal;
  if (p && !finaleShown && e.id === p.finaleAt && !params.has('autopilot'))
    finaleIn = p.finaleAfter;
});
game.events.on('lantern', persist);
game.onFrame((dt) => {
  const input = game.input;
  if (input.mutePressed) {
    input.mutePressed = false;
    // M: everything off, or (when anything was off) everything on.
    const on = !(settings.music && settings.sfx);
    settings.music = on;
    settings.sfx = on;
    applySettings(settings);
    menu.syncInputs();
  }
  if (input.pausePressed) {
    input.pausePressed = false;
    if (game.mode === 'playing') handlers.pause();
    else if (game.mode === 'paused') handlers.resume();
  }
  if (game.mode === 'playing' && finaleIn >= 0) {
    finaleIn -= dt;
    if (finaleIn < 0 && !switching) showFinale();
  }
  if (game.mode === 'playing') {
    playTime += dt;
    bankTimer += dt;
    if (bankTimer >= Config.journey.bankEvery) bankJourney();
    teach(dt);
  }
});

/** Pauses on a personal channel's last card: play the full game, or keep flying here. */
function showFinale(): void {
  finaleShown = true;
  photoCard.hide();
  game.setMode('paused');
  document.body.classList.add('paused');
  menu.showFinale();
}

/** One lesson at a time, each only while the toast is free (never over a lantern or unlock). */
function teach(dt: number): void {
  const h = Config.hints;
  const t = settings.taught;
  const steer = game.input.state;
  if (!t.steer) {
    if (Math.abs(steer.steerX) + Math.abs(steer.steerY) > h.steerInput) steerTime += dt;
    if (steerTime > h.steerLearned) {
      learn('steer');
      steerLearnedAt = playTime;
    } else if (!steerHinted && playTime > h.steerAt && !gameplay.hud.busy) {
      steerHinted = true;
      gameplay.hud.toast(steerHint(), 4);
    }
    return; // boosting waits until steering is known
  }
  if (gameplay.hud.busy) return;
  if (!t.boost && !boostHinted) {
    if (playTime > h.boostAt && (steerLearnedAt < 0 || playTime > steerLearnedAt + h.boostGap)) {
      boostHinted = true;
      gameplay.hud.toast(flapHint(), 4);
    }
    return;
  }
  teachTrick();
}

/** One trick a flight, once the basics are known (which one: core/Lessons). */
function teachTrick(): void {
  const h = Config.hints;
  // An invitation is flown once or twice: it keeps to the basics.
  if (PERSONAL_CHANNEL || trickHinted || playTime < h.trickAt) return;
  const lesson = nextTrickLesson(settings.taught, game.species.id, returning);
  if (!lesson) return;
  const s = game.flight;
  // A dive-bomb needs height: wait for it, or the first try would do nothing.
  const room = s.y - Math.max(game.flightGround(s.x, s.z), Config.world.waterLevel);
  if (lessonTrick(lesson) === 'dive' && room < Config.tricks.diveMinHeight + h.trickRoom) return;
  trickHinted = true;
  gameplay.hud.toast(lessonText(lesson, controls()), 5);
}

let fullscreenAsked = false;
/** The fullscreen and install card, at most once a visit. */
function askFullscreen(): void {
  if (fullscreenAsked || !FullscreenPrompt.wanted(params)) return;
  fullscreenAsked = true;
  new FullscreenPrompt(ui);
}

/** The first frame is about to show: fade out index.html's loading screen. */
function openCurtain(): void {
  const splash = document.getElementById('splash');
  if (!splash || splash.classList.contains('gone')) return;
  splash.classList.add('gone');
  setTimeout(() => splash.remove(), 900);
}

/** Reloads into a newer build that has downloaded (see pwa.ts), but only on the title, where
 *  a reload loses nothing: never mid-flight, on the pause menu or on the Rest card. */
function updateIfCalm(): void {
  if (!updateReady() || game.mode !== 'menu' || !menu.onTitle || switching) return;
  persist();
  applyUpdate();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    handlers.pause();
    // A phone may drop a page in the background without a word: the flight's end waits in
    // storage, sent on the next visit if this page never comes back.
    if (flightOpen) analytics?.holdFlight(flightProps('closed'));
    analytics?.flushNow();
    updateIfCalm(); // out of sight, so the reload isn't even seen
  } else if (flightOpen) analytics?.holdFlight(null);
});
addEventListener('pagehide', () => {
  persist();
  endFlight('closed');
  analytics?.flushNow();
});
// Leaving pointer lock (usually via Esc, which the browser swallows) pauses the game.
let wasLocked = false;
document.addEventListener('pointerlockchange', () => {
  const locked = !!document.pointerLockElement;
  if (wasLocked && !locked) handlers.pause();
  wasLocked = locked;
});
addEventListener('contextmenu', (e) => e.preventDefault());

applySettings(settings);
game.setMode('menu');
menu.showStart(gameplay.progress.best, game.level.id);
game.start();
track('app_open', { returning: seen.playedBefore, level: game.level.id });
void analytics?.flush(); // a player who leaves at once still counts
if (params.has('autopilot')) handlers.play(); // screenshots / demos: skip the title
// A launch with the browser's bars showing asks once, over the title (players miss the pill). A
// new player flies first: the card waits until they are back on the title.
if (params.has('fsprompt') || PERSONAL_CHANNEL || settings.taught.wisps) askFullscreen();
game.onFrame(openCurtain);

registerServiceWorker();

Object.assign(window, { __dw: game, __gp: gameplay, __audio: audio, __journey: journey });
