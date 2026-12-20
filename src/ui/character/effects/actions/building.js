/*
 * actions/building — Building -- a little 3D voxel build on a turntable under Pip's eyes.
 * Ported from esplink-mcp-robot src/faces/actions/building.py (onboard twin: actions/building.cpp).
 *
 * Shaded cubes drop from above, land with a bounce and a puff of dust, and stack layer by layer
 * into a house / tree / tower / rocket / pyramid / arch / robot, the build slowly turning. Builds
 * may slam (a layer at once, screen shake), miss (a cube teeters and slides off) or whirl (a full
 * turn mid-build); done, it spins in triumph under a sparkle, then blows apart.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pmod, pyRound, frame, flip } = LC.prim;
  const { brow, lids } = LC.painters;
  const TAU = LC.TAU;

  const BUILD = 10.0;                // s per build
  const S = 7;                       // px per cube
  const SS = 4;                      // supersample factor of the original (only its vertex grid is kept)
  const BASE = [64, 61];             // where the turntable's centre sits on screen
  const FALL = 0.32;                 // s a cube falls...
  const DROP = 22.0;                 // ...from how high (px)
  const BOUNCE = 0.14;               // s of the landing hop
  const SPIN = 1.3;                  // s the finished build spins round in triumph
  const BLAST = 1.0;                 // s the build takes to blow apart
  const TURN = 0.8;                  // rad/s the turntable idles at
  const THINGS = {                   // voxel builds: layers bottom-up, rows of a layer are depth, '#' a cube
    house: ['###/###/###', '###/###/###', '   /###/   '],
    tree: ['   / # /   ', '   / # /   ', '###/###/###', ' # /###/ # ', '   / # /   '],
    tower: ['###/###/###', '###/###/###', '###/###/###', '# #/   /# #'],
    rocket: [' # /###/ # ', ' # ', ' # ', ' # ', ' # '],
    pyramid: ['####/####/####/####', '    / ## / ## /    ', '    /  # /    /    '],
    arch: ['# #', '# #', '###'],
    robot: ['# #', '###', '###', ' # '],
  };
  // a PIL vertex on the SSx grid sits at the SS pixel's centre: (X + 0.5) / SS in 1x space; Draw adds
  // +0.5 to every vertex, so shift by this to land the 1x vector polygon where the original's was
  const VOFF = 0.5 / SS - 0.5;

  // -- the plan --------------------------------------------------------------------------------------
  /** [[i, j, k]] cubes of a build, centred on the turntable's axis. */
  function voxels(name) {
    const vox = [];
    THINGS[name].forEach((layer, k) => {
      layer.split('/').forEach((row, j) => {
        for (let i = 0; i < row.length; i++) if (row[i] === '#') vox.push([i, j, k]);
      });
    });
    const ci = (Math.max(...vox.map((v) => v[0])) + Math.min(...vox.map((v) => v[0]))) / 2;
    const cj = (Math.max(...vox.map((v) => v[1])) + Math.min(...vox.map((v) => v[1]))) / 2;
    return vox.map(([i, j, k]) => [i - ci, j - cj, k]);
  }

  /**
   * -> [cubes [[i, j, k]] in drop order, landing times, slam layer | null, miss index | null,
   * whirl time | null, finished time]. Cubes go down layer by layer, in a random order in each.
   */
  const plan = LC.memoData(function (s) {
    const names = Object.keys(THINGS).sort();
    const vox = voxels(names[Math.trunc(rand(s, 1) * names.length)]);
    const keyed = vox.map((v) => [v, rand(s, v[0], v[1], v[2])]);
    keyed.sort((a, b) => (a[0][2] - b[0][2]) || (a[1] - b[1]));
    const order = keyed.map((e) => e[0]);
    const layers = Math.max(...order.map((v) => v[2])) + 1;
    const slam = rand(s, 3) < 0.45 ? Math.trunc(rand(s, 2) * layers) : null;
    const miss = rand(s, 5) < 0.4 ? Math.trunc(rand(s, 4) * (order.length - 1)) + 1 : null;
    let lands = [];
    let t = 0.3 + FALL;
    const budget = 4.8 / order.length;                     // every build takes about as long
    for (let n = 0; n < order.length; n++) {
      const v = order[n];
      if (slam !== null && v[2] === slam && n && order[n - 1][2] === slam) {
        lands.push(lands[lands.length - 1]);               // the slammed layer all lands together
        continue;
      }
      if (n) t += budget * (0.6 + 0.8 * rand(s, n, 6)) + (slam !== null && v[2] === slam ? 0.5 : 0);
      if (n === miss) t += 0.9;                            // the one that slid off: its replacement's late
      lands.push(t);
    }
    const last = BUILD - 0.25 - BLAST - 0.15 - SPIN - 0.2 - BOUNCE;   // stretch the pace to fill the slot
    if (lands.length > 1 && lands[lands.length - 1] > lands[0]) {
      const k = (last - lands[0]) / (lands[lands.length - 1] - lands[0]);
      lands = lands.map((at) => lands[0] + (at - lands[0]) * k);
    }
    const end = lands[lands.length - 1];
    const whirl = rand(s, 8) < 0.35 ? 0.4 + rand(s, 7) * (end - 1.5) : null;
    return { vox: order, lands, slam, miss, whirl, done: end + BOUNCE + 0.2 };
  });

  function build(now) {
    const T = now.t;
    const k = Math.floor(T / BUILD);
    const t = pmod(T, BUILD);
    return [T, t, plan(Math.trunc(rand(now.seed || 0, k) * 1e6))];
  }

  /** The turntable: idling round, whipped a full turn by a whirl, spun in triumph when done. */
  function angle(T, t, p) {
    let a = TURN * T;
    if (p.whirl !== null) a += TAU * smoothstep((t - p.whirl) / 0.8);
    a += TAU * smoothstep((t - p.done) / SPIN);
    return a;
  }

  /** [[x, y, z]] world px of every cube on show -- y up from the turntable. */
  function cubes(t, p) {
    const { vox, lands, slam, miss, done } = p;
    const out = [];
    const blast = t - done - SPIN - 0.15;
    for (let n = 0; n < vox.length; n++) {
      const [i, j, k] = vox[n];
      let x = i * S;
      let y = k * S;
      let z = j * S;
      const u = t - lands[n];
      if (u < -FALL) continue;
      if (u < 0) {                                         // falling: accelerating down from above
        y += DROP * (u / FALL) ** 2;
      } else if (u < BOUNCE) {                             // a little hop on landing
        y += 2.5 * Math.sin((Math.PI * u) / BOUNCE) * (slam !== null && k === slam ? 0.5 : 1);
      }
      if (blast > 0) {                                     // blown apart: out, up, tumbling, gone
        const r = Math.hypot(i, j) + 0.5;
        const vx = ((i || rand(n, 1) - 0.5) / r) * 85;
        const vz = ((j || rand(n, 2) - 0.5) / r) * 85;
        const vy = 22 + 18 * rand(n, 3) + 3 * k;           // up a little, mostly out
        x += vx * blast;
        z += vz * blast;
        y += vy * blast - 160 * blast * blast;
      }
      out.push([x, y, z]);
    }
    if (miss !== null) {                                   // the one that slid off the edge
      const u = t - (lands[miss] - 0.9);
      if (-FALL <= u && u < 1.0) {
        const [i, j, k] = vox[miss];
        const edge = i >= 0 ? 1 : -1;
        let x = (i + edge * 0.5) * S;
        let y = k * S;
        const z = j * S;
        if (u < 0) {
          y += DROP * (u / FALL) ** 2;
        } else if (u < 0.35) {                             // teeters on the edge
          x += Math.sin(u * 40) * 1.2;
        } else {                                           // slides off and tumbles away
          const w = u - 0.35;
          x += edge * 30 * w;
          y -= 120 * w * w;
        }
        out.push([x, y, z]);
      }
    }
    return out;
  }

  // -- drawing ---------------------------------------------------------------------------------------
  /** The visible faces of one cube at world (x, y, z), turned th: [[screen quad, grey]]. */
  function faces(x, y, z, th) {
    const c = Math.cos(th);
    const sn = Math.sin(th);
    const P = (px, py, pz) => {
      const rx = px * c - pz * sn;
      const rz = px * sn + pz * c;
      return [BASE[0] + rx + VOFF, BASE[1] - py * 0.85 + rz * 0.42 + VOFF];
    };
    const h = S / 2;
    const s = S;
    const out = [];
    for (const [nx, nz, a, b] of [[1, 0, [h, -h], [h, h]], [-1, 0, [-h, h], [-h, -h]], [0, 1, [h, h], [-h, h]], [0, -1, [-h, -h], [h, -h]]]) {
      if (nx * sn + nz * c > 0.01) {                       // facing us
        const light = 0.5 + 0.5 * (nx * c - nz * sn);      // lit from the left-front
        out.push([[P(x + a[0], y, z + a[1]), P(x + b[0], y, z + b[1]),
          P(x + b[0], y + s, z + b[1]), P(x + a[0], y + s, z + a[1])], pyRound(30 + 120 * light)]);
      }
    }
    out.push([[P(x - h, y + s, z - h), P(x + h, y + s, z - h), P(x + h, y + s, z + h), P(x - h, y + s, z + h)], 255]);
    return out;
  }

  /** A per-play reusable layer (rebuilt when the device scale changes), cleared. */
  function layer(now, key, mode) {
    const st = now.store;
    let s = st[key];
    if (!s || s.scale !== LC.FRAME.scale) s = st[key] = LC.newImage(mode, [LC.W, LC.H], 0, { persistent: true });
    else s.clear();
    return s;
  }

  /**
   * PIL `polygon(quad, fill=g, outline=0, width=...)` on an 'L' layer: the quad REPLACES what is
   * under it with grey g (a plain anti-aliased fill -- Draw.polygon's extra 1 px edge stroke would
   * composite twice at partial alpha and bevel every face), and an `edge` px dark outline is cut
   * INSIDE the quad, as Pillow draws a wide polygon outline.
   */
  function facePoly(s, pts, g, edge) {
    const c = s.ctx;
    c.save();
    c.setTransform(s.scale, 0, 0, s.scale, 0, 0);
    c.beginPath();
    for (let i = 0; i < pts.length; i++) {
      if (i) c.lineTo(pts[i][0] + 0.5, pts[i][1] + 0.5);
      else c.moveTo(pts[i][0] + 0.5, pts[i][1] + 0.5);
    }
    c.closePath();
    c.globalCompositeOperation = 'destination-out';
    c.globalAlpha = 1;
    c.fillStyle = '#000';
    c.fill();
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = g / 255;
    c.fillStyle = '#fff';
    c.fill();
    if (edge) {
      c.clip();
      c.globalCompositeOperation = 'destination-out';
      c.globalAlpha = 1;
      c.strokeStyle = '#000';
      c.lineWidth = 2 * edge;
      c.lineJoin = 'miter';
      c.stroke();
    }
    c.restore();
  }

  /**
   * Paint the cubes back to front in greys and outline the whole silhouette. The original drew at
   * 4x, BOX-shrank, thresholded the cover and halftoned the grey; here the shapes are drawn at 1x as
   * vectors and the grey is real alpha. Same layer algebra, done in place on per-play layers:
   * rim = MaxFilter(cover) - cover lit, cover carved, grey * cover lit.
   */
  function render(now, img, W, H, cbs, th) {
    const art = layer(now, 'art', 'L');
    const mask = layer(now, 'mask', 'L');
    const m = mask.draw;
    const c = Math.cos(th);
    const sn = Math.sin(th);
    const order = cbs.map((q) => [q, Math.floor(q[1] / S), q[0] * sn + q[2] * c]);
    order.sort((p, q) => (p[1] - q[1]) || (p[2] - q[2]) || (p[0][1] - q[0][1]));
    for (const [[x, y, z]] of order) {
      for (const [quad, g] of faces(x, y, z, th)) {
        facePoly(art, quad, g, g === 255 ? SS / 2 / SS : 0);
        m.polygon(quad, { fill: 255 });
      }
    }
    const cover = mask;
    const rim = layer(now, 'rim', 'L');                     // MaxFilter(3) of the cover...
    const r = 1;
    for (let i = 0; i < 8; i++) rim._blit(cover, Math.cos((i / 8) * TAU) * r, Math.sin((i / 8) * TAU) * r);
    rim._blit(cover, 0, 0);
    rim._blit(cover, 0, 0, W, H, 'destination-out');        // ...minus the cover
    img.paste(1, [0, 0], rim);                              // a lit outline round it all
    img.paste(0, [0, 0], cover);
    art._blit(cover, 0, 0, W, H, 'destination-in');         // grey * cover
    img.paste(1, [0, 0], LC.prim.halftone(art));
  }

  function screen(x, y, z, th) {
    const c = Math.cos(th);
    const sn = Math.sin(th);
    return [BASE[0] + x * c - z * sn, BASE[1] - y * 0.85 + (x * sn + z * c) * 0.42];
  }

  /** Landing time of the slammed layer's first cube. */
  function slamAt(p) {
    for (let n = 0; n < p.vox.length; n++) if (p.vox[n][2] === p.slam) return p.lands[n];
    return null;
  }

  function overlay(d, W, H, now) {
    const img = frame(d);
    if (!img) return;
    const [T, t, p] = build(now);
    const { vox, lands, slam, done } = p;
    const th = angle(T, t, p);
    let hop = 0.0;
    if (slam !== null) {                                   // the slammed layer jolts the whole build
      const u = t - slamAt(p);
      if (u >= 0 && u < 0.25) hop = 3 * Math.sin((Math.PI * u) / 0.25);
    }
    const cbs = cubes(t, p).map(([x, y, z]) => [x, y + hop, z]);
    if (cbs.length) render(now, img, W, H, cbs, th);
    for (let n = 0; n < vox.length; n++) {                 // dust puffing out under each landing
      const [i, j, k] = vox[n];
      const u = t - lands[n];
      if (u >= 0 && u < 0.22 && t < done + SPIN) {
        const [sx, sy] = screen(i * S, k * S, j * S, th);
        for (const side of [-1, 1]) flip(d, sx + side * (5 + 14 * u), sy + 3 - 6 * u);
      }
    }
    if (done + 0.3 < t && t < done + SPIN) {               // a sparkle over the finished build
      const f = (t - done - 0.3) / (SPIN - 0.3);
      const r = pyRound(3 * Math.sin(Math.PI * f));
      const top = Math.max(...vox.map((v) => v[2])) + 1;
      const sx = BASE[0] + 12;
      const sy = BASE[1] - top * S * 0.85 - 6;
      for (let k = 1; k <= r; k++) {
        for (const [dx, dy] of [[k, 0], [-k, 0], [0, k], [0, -k]]) flip(d, sx + dx, sy + dy);
      }
    }
    if (slam !== null) {                                   // ...and shakes the screen
      const at = slamAt(p);
      if (t - at >= 0 && t - at < 0.1) {
        const snap = img.copy();
        d.rectangle([0, 0, W - 1, H - 1], { fill: 0 });
        img.paste(snap, [0, pmod(Math.trunc((t - at) * 60), 2) ? 2 : -1]);
      }
    }
  }

  /** Eyes up out of the build's way; watch each cube land; swept by a whirl. */
  function pose(now) {
    const [T, t, p] = build(now);
    const { vox, lands, whirl, done } = p;
    let gx = Math.sin(now * 0.6) * 1.5;
    let gy = -11.0;
    let h = 0.72;
    let newest = -1;
    for (let n = 0; n < vox.length; n++) if (-FALL <= t - lands[n] && t - lands[n] < 0.15) newest = n;
    if (newest >= 0) {                                     // glance at where the newest one lands
      const [i, j, k] = vox[newest];
      const [sx] = screen(i * S, k * S, j * S, angle(T, t, p));
      gx = (sx - 64) * 0.25;
      if (t - lands[newest] >= 0) gy += 1.5 * Math.sin((Math.PI * (t - lands[newest])) / 0.15);
    }
    if (whirl !== null && whirl <= t && t < whirl + 0.8) gx += 5 * Math.sin((TAU * (t - whirl)) / 0.8);   // swept round with it
    if (t > done + SPIN + 0.15) {                          // it blows apart: a flinch
      const u = t - done - SPIN - 0.15;
      h -= 0.2 * Math.sin(Math.PI * Math.min(1.0, u / 0.4));
    }
    return [gx, gy, h];
  }

  /** 0..1 a moment of concentration: a slammed layer, the last cube, a cube teetering on the edge. */
  function focus(t, p) {
    const { lands, slam, miss } = p;
    const beats = [[lands[lands.length - 1], 0.5]];        // the final piece
    if (slam !== null) beats.push([slamAt(p) - 0.3, 0.7]);
    if (miss !== null) beats.push([lands[miss] - 0.9, 1.0]);   // watching it teeter
    let best = null;
    for (const [at, dur] of beats) {
      if (t - at >= 0 && t - at < dur) {
        const v = Math.sin((Math.PI * (t - at)) / dur);
        if (best === null || v > best) best = v;
      }
    }
    return best === null ? 0.0 : best;
  }

  /** Pip's own plain eyes, narrowing only in a moment of real concentration. */
  function eyes(d, x, y, w, h, right, now) {
    const [, t, p] = build(now);
    const k = focus(t, p);
    if (k > 0.02) {
      brow(d, x, y, w, h, 0.28 * k, 0.08 * k, right);
      lids(d, x, y, w, h, 0.0, 1 - 0.16 * k);
    }
  }

  return LC.action('building', { mood: 'neutral', pose, overlay, eyes });
});
