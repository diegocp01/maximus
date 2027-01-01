import { Vector3 } from "three";

// combat.mp3 packs fixed-width takes. Times are source seconds before pitch
// changes. The crowd recording has a 12 s crossfaded loop and a separate roar.
const CUES = {
  //        offset, duration, takes, uses tension.mp3
  step: [0, 0.4, 4],
  links: [1.6, 0.35, 4],
  swing: [3, 0.45, 3],
  thud: [4.35, 0.55, 4],
  bronze: [6.55, 0.65, 3],
  effort: [8.5, 0.8, 4],
  fall: [11.7, 1.8, 1],
  wood: [13.5, 0.65, 3],
  // tension.mp3
  parry: [0, 0.8, 3, true],
  pulse: [2.4, 0.5, 4, true],
  breath: [4.4, 1.55, 4, true],
  chant: [10.6, 10.5, 1, true],
};

const random = (min, max) => min + Math.random() * (max - min);
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));

// Model a few strong stone wall returns, then a diffuse, frequency-damped
// tail. One stereo convolution for the whole match, no per-hit echo nodes.
function stoneReflections(ctx) {
  const rate = ctx.sampleRate;
  const impulse = ctx.createBuffer(2, Math.floor(rate * 1.24), rate);
  for (let ear = 0; ear < 2; ear += 1) {
    const samples = impulse.getChannelData(ear);
    let air = 0;
    for (let i = Math.floor(rate * 0.05); i < samples.length; i += 1) {
      air = air * 0.67 + random(-0.33, 0.33);
      samples[i] = air * Math.sqrt(3.9 / rate) * Math.exp((-5.4 * i) / rate);
    }
    // The near parapet reflects first. Off-axis returns from the two
    // galleries arrive at slightly different times in the left and right ears.
    const returns = ear ? [0.057, 0.089, 0.145, 0.201, 0.284] : [0.049, 0.103, 0.139, 0.223, 0.251];
    returns.forEach((seconds, i) => {
      const start = Math.round(rate * seconds);
      const level = 0.18 * 0.78 ** i;
      samples[start] += level;
      samples[start + 1] += level * 0.32;
    });
  }
  const room = ctx.createConvolver();
  room.normalize = false;
  room.buffer = impulse;
  return room;
}

export function createArenaAudio(clipUrls = {}, camera) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const position = new Vector3();
  const previous = {};
  let enabled = Boolean(AudioCtx);
  let muted = false;
  let unlocked = false;
  let ctx, master, effects, crowd, combat, audience, tension, noise, sleepTimer, filter;
  const sustained = new Map();
  let replaying = false;
  let round, boosted, lastChant, nextChant, nextBreath, nextBeat, lastBreather;
  let excitement = 0;
  let lastEffort = -1;
  let lastCheer = -1;
  let lastStep = -1;

  async function load(url) {
    if (!url) return null;
    try {
      const res = await fetch(url);
      if (res.ok) return await ctx.decodeAudioData(await res.arrayBuffer());
    } catch {
      // A missing file or unsupported codec still allows the other bank to play.
    }
    return null;
  }

  function fallbackNoise() {
    if (noise) return noise;
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 1; i < data.length; i += 1) {
      data[i] = data[i - 1] * 0.93 + random(-0.09, 0.09);
    }
    return noise;
  }

  function startCrowd(buffer) {
    audience = buffer;
    const bed = ctx.createBufferSource();
    bed.buffer = buffer || fallbackNoise();
    bed.loop = true;
    bed.loopStart = buffer ? 0.1 : 0;
    bed.loopEnd = buffer ? 12.1 : bed.buffer.duration;
    bed.playbackRate.value = 0.94;
    bed.connect(crowd);
    bed.start(0, random(bed.loopStart, bed.loopEnd));
    crowd.gain.setTargetAtTime(0.19 + excitement * 0.21, ctx.currentTime, 0.35);
  }

  function init() {
    try {
      ctx = new AudioCtx({ latencyHint: "interactive" });
    } catch {
      enabled = false;
      return;
    }
    master = ctx.createGain();
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 10;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.15;
    filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = ctx.sampleRate * 0.46;
    filter.Q.value = -3;
    master.connect(filter).connect(compressor).connect(ctx.destination);
    crowd = ctx.createGain();
    crowd.gain.value = 0;
    crowd.connect(master);
    effects = ctx.createGain();
    effects.connect(master);
    effects.connect(stoneReflections(ctx)).connect(master);
    load(clipUrls.combat).then((buffer) => {
      combat = buffer;
    });
    load(clipUrls.crowd).then(startCrowd);
    load(clipUrls.tension).then((buffer) => {
      tension = buffer;
    });
    document.addEventListener("visibilitychange", syncPlayback);
  }

  function syncPlayback() {
    if (!enabled || !unlocked) return;
    const silent = muted || document.hidden;
    if (!ctx && !silent) init();
    if (!ctx) return;
    clearTimeout(sleepTimer);
    master.gain.setTargetAtTime(silent ? 0 : replaying ? 0.33 : 0.9, ctx.currentTime, 0.015);
    if (silent) {
      fadeSustained();
      // Let short effects finish silently so unmuting won't replay a stale hit.
      sleepTimer = setTimeout(() => ctx.suspend().catch(() => {}), 2100);
    } else if (ctx.state !== "running") {
      ctx.resume().catch(() => {});
    }
  }

  function active() {
    return !muted && ctx?.state === "running" && !document.hidden;
  }

  function fadeSustained() {
    for (const [source, volume] of sustained) {
      volume.gain.cancelScheduledValues(ctx.currentTime);
      volume.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
      source.stop(ctx.currentTime + 0.3);
    }
    sustained.clear();
  }

  function play(name, player, gain, pitch = 1, delay = 0) {
    if (!active() || gain <= 0) return;
    const [offset, duration, count, secondary] = CUES[name];
    const bank = secondary ? tension : combat;
    if (!bank && !["bronze", "wood", "thud", "swing", "fall", "parry"].includes(name)) return;
    // Exclude the preceding take without retrying random picks.
    const index =
      previous[name] == null
        ? Math.floor(Math.random() * count)
        : (previous[name] + 1 + Math.floor(Math.random() * (count - 1))) % count;
    previous[name] = index;
    const source = ctx.createBufferSource();
    const volume = ctx.createGain();
    const panner = ctx.createStereoPanner();
    // The heartbeat is perceived inside the head, without a wall echo.
    source
      .connect(volume)
      .connect(panner)
      .connect(name === "pulse" ? master : effects);
    const start = ctx.currentTime + delay;
    const pan =
      camera && player
        ? clamp(
            position
              .copy(player)
              .setY(player.y + (player.isVector3 ? 0 : 1.3))
              .project(camera).x,
            -0.85,
            0.85,
          )
        : 0;
    panner.pan.setValueAtTime(pan, start);
    if (name === "swing") panner.pan.linearRampToValueAtTime(pan * 0.35, start + 0.17);

    source.buffer = bank || fallbackNoise();
    const rate = bank ? pitch * random(0.93, 1.06) : name === "bronze" || name === "parry" ? 2.5 : 0.7;
    source.playbackRate.value = rate;
    const stop = start + (bank ? duration / rate : 0.18);
    const level = gain * random(0.91, 1);
    volume.gain.setValueAtTime(level, start);
    if (bank) volume.gain.setValueAtTime(level, stop - 0.025);
    volume.gain.exponentialRampToValueAtTime(0.0001, stop);
    if (secondary && name !== "parry") {
      sustained.set(source, volume);
      source.onended = () => sustained.delete(source);
    }
    source.start(start, bank ? offset + index * duration : 0);
    source.stop(stop);
  }

  function effort(player, level) {
    if (!active() || ctx.currentTime - lastEffort < 0.52) return;
    lastEffort = ctx.currentTime;
    play("effort", player, level, player?.id === "p1" ? 0.84 : 1.04, random(0.012, 0.05));
  }

  function cheer(knockout) {
    if (!active() || !audience || (!knockout && ctx.currentTime - lastCheer < 1.35)) return;
    lastCheer = ctx.currentTime;
    const source = ctx.createBufferSource();
    const volume = ctx.createGain();
    source.buffer = audience;
    source.playbackRate.value = random(0.88, 0.99);
    source.connect(volume).connect(master);
    const start = ctx.currentTime + 0.14;
    const end = start + (knockout ? 4.85 : 1.32);
    volume.gain.setValueAtTime(0, start);
    volume.gain.linearRampToValueAtTime(knockout ? 0.75 : 0.23, start + 0.28);
    volume.gain.setValueAtTime(knockout ? 0.72 : 0.18, start + (knockout ? 2.1 : 0.42));
    volume.gain.linearRampToValueAtTime(0, end);
    source.start(start, knockout ? 12.2 : random(12.7, 14.6));
    source.stop(end);
  }

  function setCrowdLevel(level) {
    const target = clamp(level, 0, 2);
    if (!active() || Math.abs(excitement - target) < 0.025) return;
    excitement = target;
    crowd.gain.setTargetAtTime(0.19 + excitement * 0.21, ctx.currentTime, 0.31);
  }

  function update(players, state, maxHealth, replay = false) {
    if (!active()) return;
    const now = ctx.currentTime;
    if (replaying !== replay) {
      replaying = replay;
      master.gain.setTargetAtTime(replay ? 0.33 : 0.9, now, 0.07);
      filter.frequency.setTargetAtTime(replay ? 1450 : ctx.sampleRate * 0.46, now, 0.075);
    }
    if (round !== state.startedPerformanceMs) {
      round = state.startedPerformanceMs;
      fadeSustained();
      lastChant = -Infinity;
      nextChant = now + random(9, 14);
      nextBreath = nextBeat = now;
      boosted = false;
    }
    if (replay || !state.fightStarted || state.isOver) {
      if (sustained.size) fadeSustained();
      setCrowdLevel(state.isOver ? state.crowdKoSurge : 0);
      return;
    }
    const [a, b] = players;
    const weak = Math.min(a.health, b.health) / maxHealth;
    const stress = clamp(1 - weak / 0.38, 0, 1);
    const boost = state.spectacleLevel > 1.3;
    setCrowdLevel((boost ? 0.36 : 0) + state.crowdSurge * 0.4 - stress * 0.075);
    if (!tension) return;

    // The stands answer pressure in waves. A manual boost calls the next
    // one forward without stacking multiple chants during rapid clicks.
    if (boost && !boosted && now - lastChant > 12) nextChant = now;
    boosted = boost;
    if (now >= nextChant && (boost || state.crowdSurge > 0.65 || stress > 0)) {
      play("chant", null, boost ? 0.37 : 0.24, boost ? 1 : 0.94);
      lastChant = now;
      nextChant = now + random(25, 35);
    }
    const strainA = Math.max(1 - a.health / maxHealth, 1 - a.stamina / 100);
    const strainB = Math.max(1 - b.health / maxHealth, 1 - b.stamina / 100);
    const breath = clamp((Math.max(strainA, strainB) - 0.48) / 0.52, 0, 1);
    if (stress <= 0 && !breath) return;
    // Use one listener heartbeat, even when both fighters are exhausted.
    // Each take contains both the first thump and the shorter second beat.
    if (weak <= 0.3 && now >= nextBeat) {
      play("pulse", null, 0.23 + stress * 0.31, 1 + stress * 0.12);
      nextBeat = now + 60 / (84 + stress * 59);
    }
    if (now >= nextBreath && now - lastEffort > 0.34) {
      const both = Math.min(strainA, strainB) > 0.62;
      const fighter = both ? (lastBreather === a ? b : a) : strainA > strainB ? a : b;
      play("breath", fighter, 0.14 + breath * 0.26, fighter === a ? 0.87 : 1.02);
      lastBreather = fighter;
      nextBreath = now + random(2.65, 3.3) - breath * 0.81;
    }
  }

  return {
    get enabled() {
      return enabled;
    },
    get muted() {
      return muted;
    },
    setMuted(value) {
      muted = Boolean(value);
      syncPlayback();
      return muted;
    },
    resume() {
      unlocked = true;
      if (ctx?.state !== "running") syncPlayback();
    },
    step(strength = 1, player) {
      if (!active()) return;
      // Rapidly alternating feet should read as a scuffle, not individual hits.
      const spacing = clamp((ctx.currentTime - lastStep) / 0.2, 0.48, 1);
      lastStep = ctx.currentTime;
      play("step", player, spacing * (0.11 + strength * 0.23), 0.85 + strength * 0.1);
      if (strength * spacing > 0.52) play("links", player, strength * 0.09, 0.76, 0.032);
    },
    swing(strength = 1, player, flavor) {
      play("swing", player, 0.57 * strength, flavor === "slash" ? 0.97 : 1.14);
      if (Math.random() < 0.36) effort(player, 0.31);
    },
    clash(strength = 1, player) {
      const heavy = player?.fighter?.shield?.name === "shieldRect";
      const pitch = (heavy ? 0.91 : 1.02) * (1.12 - 0.14 * strength);
      play(heavy ? "wood" : "bronze", player, strength, pitch);
      play("links", player, 0.16 * strength, pitch, 0.038);
      if (strength > 1) {
        play("thud", player, 0.24 * strength, 0.78, 0.012);
        cheer(false);
      }
    },
    deflect(strength = 1, position) {
      play("parry", position, 1.14 * strength);
      if (strength > 0.94) cheer(false);
    },
    thud(strength = 1, player) {
      play("thud", player, 1.06 * strength, 1.16 - 0.18 * strength);
      if (player?.lastZone === "head") play("bronze", player, 0.49 * strength, 0.84, 0.01);
      effort(player, 0.54);
      if (player?.health !== 0) cheer(false);
    },
    hit(strength = 1, player) {
      play("thud", player, strength * 0.75, 1.1);
    },
    fall(player) {
      play("fall", player, 1.3, 0.9);
    },
    roar() {
      cheer(true);
    },
    update,
  };
}
