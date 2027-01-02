import { Config } from '../core/Config';
import type { Game } from '../core/Game';
import type { Progress } from '../core/Progress';
import { clamp } from '../core/math';
import type { SpeciesId } from '../player/Species';
import { AudioEngine } from './AudioEngine';
import { Music, type MusicParams } from './Music';
import { Sfx } from './Sfx';
import type { MusicStyle } from './styles';

/** Connects gameplay events and flight state to the music and SFX. */
export class GameAudio {
  readonly engine = new AudioEngine();
  private readonly music = new Music(this.engine);
  private readonly sfx = new Sfx(this.engine);
  private speciesId: SpeciesId;
  private readonly params: MusicParams = {
    speed: 0,
    altitude: 0,
    flow: 0,
    dayKey: 0,
    paused: false,
  };

  constructor(game: Game, progress: Progress) {
    this.speciesId = game.species.id;
    this.sfx.setSpecies(this.speciesId);
    this.engine.onReady(() => {
      this.music.start();
      this.sfx.start();
    });
    game.events.on('flap', () => this.sfx.flap());
    game.events.on('wingbeat', () => this.sfx.wingbeat());
    game.events.on('wisp', (e) => this.music.playWispNote(e.flow));
    game.events.on('lantern', () => this.music.lantern());
    game.events.on('lanternReached', () => this.music.lanternReached());
    game.events.on('trickStart', (e) => {
      this.music.trick(e.kind);
      if (e.kind === 'dive') this.sfx.dive();
      else this.sfx.roll();
    });
    game.events.on('trick', (e) => this.music.land(e.kind));
    game.events.on('unlock', () => this.music.unlocked());
    game.events.on('discovery', () => this.music.discovered());
    game.events.on('arrival', () => this.music.arrived());
    game.events.on('turn', (e) => {
      // (A small turn is only the land settling under the bird.)
      if (Math.abs(e.turn.angle) < 1.2) return;
      this.sfx.turnOver();
      this.music.turnedOver();
    });
    game.events.on('contact', (e) => this.sfx.contact(e.kind, e.strength));
    game.events.on('updraft', () => this.sfx.updraft());
    game.events.on('cloud', (e) =>
      e.water ? this.sfx.waterDive(e.inside, e.strength) : this.sfx.cloud(e.inside, e.strength),
    );
    game.events.on('breach', (e) => this.sfx.waterDive(!e.out, e.strength));
    game.onStep(() => {
      const s = game.flight;
      if (s.emerged) this.sfx.emerge(game.world.flightGround(s.x, s.z) < Config.world.waterLevel);
    });
    // Audio params are smoothed with setTargetAtTime, so ~10 updates/s is plenty and keeps
    // AudioParam automation lists short.
    let last = 0;
    game.onFrame(() => {
      if (this.speciesId !== game.species.id) this.setSpecies(game.species.id);
      // A storm's thunder sounds the frame it arrives.
      const w = game.world.weather;
      if (w && w.thunder > 0) {
        if (this.engine.ready && game.mode !== 'paused') this.sfx.thunder(w.thunder, w.thunderNear);
        w.thunder = 0;
      }
      // So does a glacier's calving.
      const r = game.world.rumble;
      if (r && r.loud > 0) {
        if (this.engine.ready && game.mode !== 'paused') this.sfx.calve(r.loud, r.near);
        r.loud = 0;
      }
      // And a whale's song.
      const song = game.world.song;
      if (song && song.loud > 0) {
        if (this.engine.ready && game.mode !== 'paused') this.sfx.whale(song.loud, song.phrase);
        song.loud = 0;
      }
      // And a paper flower's burst.
      const bloom = game.world.bloom;
      if (bloom) {
        if (this.engine.ready && game.mode !== 'paused') {
          if (game.world.ambience === 'worlds') this.sfx.worldOpens(bloom);
          else if (game.world.turn) this.sfx.pearl(bloom);
          else this.sfx.unfold(bloom);
          this.music.bloomed(bloom, game.world.bloomKind);
        }
        game.world.bloom = 0;
      }
      // And each month of a year wound on a spool.
      if (game.world.month) {
        if (this.engine.ready && game.mode !== 'paused') this.music.monthWound(game.world.month);
        game.world.month = 0;
      }
      const now = performance.now();
      if (!this.engine.ready || now - last < 100) return;
      last = now;
      const c = Config.flight;
      const s = game.flight;
      const p = this.params;
      p.speed = clamp((s.speed - c.minSpeed) / (c.maxSpeed - c.minSpeed), 0, 1);
      p.altitude = clamp((s.y - Config.world.waterLevel) / c.maxAltitude, 0, 1);
      p.flow = progress.flow;
      p.dayKey = game.day.keyIndex;
      const year = game.world.season;
      if (year !== undefined) {
        const night = p.dayKey === 4;
        const q = Math.floor(year * 4 + 0.5) % 4;
        // The warm half of the year has a key of its own after dark.
        p.dayKey = night && q < 2 ? 4 : q;
        // Now and then, the season itself (about every eight seconds).
        if (game.mode !== 'paused' && Math.random() < 0.012) {
          if (game.world.ambience === 'worlds') this.sfx.elsewhere(q, night);
          else this.sfx.season(q, night);
        }
      }
      p.paused = game.mode === 'paused';
      this.music.setParams(p);
      // Thin air hardly rushes past.
      this.sfx.update(p.speed * (1 - (game.world.hush ?? 0)), p.paused);
      this.sfx.weather(w ? w.rain : 0, w ? w.wind : 0, p.paused);
      // Inside a cloud everything sounds thick and close, deepest a few metres down.
      // Under the sea all of it is a little dulled, until a leap out opens it up again.
      const sea = game.world.sea;
      const under = sea !== undefined && s.y < sea.surface;
      this.engine.setMuffle(
        under ? Config.deep.muffle : s.cloud / c.cloudMuffle,
        c.cloudCutoff,
        0.08,
      );
      // Under deep water, now and then a bubble rises past the bird.
      if (
        (under && Math.random() < 0.12) ||
        (s.cloud > c.cloudIn &&
          game.world.flightGround(s.x, s.z) < Config.world.waterLevel &&
          Math.random() < 0.35)
      )
        this.sfx.bubble();
    });
  }

  /** Level change: the music takes on the level's style. */
  setStyle(style: MusicStyle): void {
    this.music.setStyle(style);
  }

  /** Species change: SFX takes on the bird's own acoustic voice. */
  setSpecies(id: SpeciesId): void {
    this.speciesId = id;
    this.sfx.setSpecies(id);
  }

  /** Call from a user gesture. */
  unlock(): void {
    this.engine.unlock();
  }
}
