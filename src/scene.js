// The world behind the page: one continuous run of power system, from the
// generator to the customer's door, flown through by scrolling.
// Everything is drawn as single-line "drawing" linework to match the blueprint look.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';

const BG = 0x081a2b;
const C = {
  dead: new THREE.Color(0x5f7c97).multiplyScalar(0.55),
  ink: new THREE.Color(0xa9bdd0).multiplyScalar(0.5),
  live: new THREE.Color(0xf5b700).multiplyScalar(1.7),
  red: new THREE.Color(0xe5564b).multiplyScalar(1.5),
  blue: new THREE.Color(0x5b9be6).multiplyScalar(1.5),
  warm: new THREE.Color(0xffd98a).multiplyScalar(1.5),
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- the route
// Camera route, keyed by distance along the line (z). Positions between the
// keys are smoothed with a Catmull-Rom spline.
const ROUTE = [
  [24, -3.5, 5.2], [-25, -1, 5.6], [-75, -11, 11], [-150, -10, 14], [-225, -9, 14],
  [-262, -4, 9.5], [-300, 3, 7], [-345, 5, 5.6], [-400, 3, 4.6], [-455, 1.5, 4.1],
  [-510, 0, 3.7], [-560, 0, 4.2], [-600, 0, 4.4],
];
const ROUTE_END = -610;

function buildRouteTable() {
  const pts = ROUTE.map(([z, x, y]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const N = 1600, table = [];
  for (let i = 0; i <= N; i++) table.push(curve.getPoint(i / N));
  return (z, out) => {
    // z decreases along the table
    z = clamp(z, ROUTE_END, ROUTE[0][0]);
    let lo = 0, hi = N;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (table[m].z > z) lo = m; else hi = m; }
    const a = table[lo], b = table[hi];
    const t = (a.z - z) / Math.max(1e-6, a.z - b.z);
    return out.set(lerp(a.x, b.x, t), lerp(a.y, b.y, t), z);
  };
}

// --------------------------------------------------------------- helpers
class Segs {
  constructor() { this.p = []; }
  add(x1, y1, z1, x2, y2, z2) { this.p.push(x1, y1, z1, x2, y2, z2); return this; }
  poly(points, close) {
    for (let i = 0; i < points.length - 1; i++) this.add(...points[i], ...points[i + 1]);
    if (close) this.add(...points[points.length - 1], ...points[0]);
    return this;
  }
  box(cx, cy, cz, w, h, d) {
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    this.poly([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], true);
    this.poly([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], true);
    this.add(x0, y0, z0, x0, y1, z0).add(x1, y0, z0, x1, y1, z0).add(x1, y0, z1, x1, y1, z1).add(x0, y0, z1, x0, y1, z1);
    return this;
  }
  // circle in a plane facing +z (or rotated about y / x by axis)
  ring(cx, cy, cz, r, n = 40, axis = 'z') {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r;
      pts.push(axis === 'z' ? [cx + c, cy + s, cz] : axis === 'x' ? [cx, cy + c, cz + s] : [cx + c, cy, cz + s]);
    }
    return this.poly(pts, true);
  }
  line(a, b) { return this.add(...a, ...b); }
}

export function createScene(canvas, opts = {}) {
  const reduced = !!opts.reduced;
  const coarse = !!opts.coarse;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  const dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 1.75);
  renderer.setPixelRatio(dpr);
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG);
  scene.fog = new THREE.Fog(BG, 70, 420);

  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 900);
  const lineMats = [];
  const mkMat = (color, width, extra = {}) => {
    const m = new LineMaterial({ color, linewidth: width, transparent: true, depthWrite: false, fog: true, ...extra });
    m.userData.baseOpacity = extra.opacity ?? 1;
    lineMats.push(m);
    return m;
  };
  const segs = (s, mat) => { const g = new LineSegmentsGeometry(); g.setPositions(s.p); const l = new LineSegments2(g, mat); l.frustumCulled = false; scene.add(l); return l; };
  const flowLine = (pts, color, width, dash, gap, speed) => {
    const g = new LineGeometry(); g.setPositions(pts.flat());
    const m = mkMat(color, width, { dashed: true, dashSize: dash, gapSize: gap, dashScale: 1 });
    m.userData.speed = speed;
    const l = new Line2(g, m); l.computeLineDistances(); l.frustumCulled = false; scene.add(l);
    return l;
  };
  const baseLine = (pts, color, width, opacity) => {
    const g = new LineGeometry(); g.setPositions(pts.flat());
    const m = mkMat(color, width, { opacity });
    const l = new Line2(g, m); l.frustumCulled = false; scene.add(l);
    return l;
  };

  // ------------------------------------------------------------ ground grid
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(520, 1000),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uColor: { value: new THREE.Color(0x5b84ad) }, uEnergy: { value: 0 } },
      vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `
        varying vec3 vW; uniform vec3 uColor; uniform float uEnergy;
        float grid(vec2 p, float s){ vec2 g = abs(fract(p/s-.5)-.5)/fwidth(p/s); return 1.-min(min(g.x,g.y),1.); }
        void main(){
          float d = distance(vW.xz, cameraPosition.xz);
          float minor = grid(vW.xz, 4.), major = grid(vW.xz, 20.);
          float a = (minor*.10 + major*.22) * smoothstep(240., 20., d);
          // a faint front of light that follows the camera: the line is "live" up to here
          a += major * .12 * smoothstep(40., 0., abs(vW.z - cameraPosition.z + 18.)) * uEnergy;
          gl_FragColor = vec4(uColor, a);
        }`,
    }),
  );
  ground.rotation.x = -Math.PI / 2; ground.position.set(0, 0, -300);
  ground.material.extensions = { derivatives: true };
  scene.add(ground);

  // -------------------------------------------------------------- GENERATOR
  const gen = new THREE.Group(); gen.position.set(opts.narrow ? 0 : 13, opts.narrow ? 9.5 : 6.4, -22); scene.add(gen);
  {
    const stator = new Segs();
    stator.ring(0, 0, 0, 5.2, 72).ring(0, 0, 0, 4.5, 72).ring(0, 0, 0, 3.7, 72);
    for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2; stator.add(Math.cos(a) * 3.7, Math.sin(a) * 3.7, 0, Math.cos(a) * 4.5, Math.sin(a) * 4.5, 0); }
    const sl = segs(stator, mkMat(C.ink, 1.2, { opacity: 0.9 })); scene.remove(sl); gen.add(sl);

    const rotor = new THREE.Group(); gen.add(rotor); gen.userData.rotor = rotor;
    const rs = new Segs();
    rs.ring(0, 0, 0, 2.6, 60).ring(0, 0, 0, 0.7, 24);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; rs.add(Math.cos(a) * 0.7, Math.sin(a) * 0.7, 0, Math.cos(a) * 2.6, Math.sin(a) * 2.6, 0); }
    const rl = segs(rs, mkMat(C.dead, 1.4, { opacity: 1 })); scene.remove(rl); rotor.add(rl);

    // live field winding on the rotor
    const wind = []; for (let i = 0; i <= 96; i++) { const a = (i / 96) * Math.PI * 2; wind.push([Math.cos(a) * 3.15, Math.sin(a) * 3.15, 0]); }
    const wl = flowLine(wind, C.live, 2.4, 1.6, 2.2, 3.0); scene.remove(wl); rotor.add(wl);
    // shaft going back into the page
    const shaft = new Segs().line([0, 0, 0], [0, 0, -14]).ring(0, 0, -6, 0.7, 20).ring(0, 0, -12, 0.7, 20);
    const sh = segs(shaft, mkMat(C.dead, 1.2, { opacity: 0.8 })); scene.remove(sh); gen.add(sh);
  }
  // lightning between rotor and stator, redrawn a few times per second
  const arcGeo = new LineGeometry(); arcGeo.setPositions(new Float32Array(3 * 18));
  const arcMat = mkMat(C.warm, 1.6, { opacity: 0 });
  const arc = new Line2(arcGeo, arcMat); arc.frustumCulled = false; gen.add(arc);
  let arcClock = 0;
  const redrawArc = () => {
    const a0 = Math.random() * Math.PI * 2, a1 = a0 + (Math.random() - 0.5) * 0.8;
    const p = [];
    for (let i = 0; i < 18; i++) {
      const t = i / 17, a = lerp(a0, a1, t), r = lerp(2.6, 3.7, t) + (i > 0 && i < 17 ? (Math.random() - 0.5) * 0.35 : 0);
      p.push(Math.cos(a) * r, Math.sin(a) * r, 0);
    }
    arcGeo.setPositions(p);
  };

  // three phase waves, flowing across the first screen
  const WAVE_N = 140;
  const waves = [
    { c: C.live, ph: 0 }, { c: C.red, ph: (Math.PI * 2) / 3 }, { c: C.blue, ph: (Math.PI * 4) / 3 },
  ].map((w) => {
    const g = new LineGeometry(); g.setPositions(new Float32Array(WAVE_N * 3));
    const m = mkMat(w.c, 1.7, { opacity: 0.85 });
    const l = new Line2(g, m); l.frustumCulled = false; scene.add(l);
    return { ...w, g, l, m, buf: new Float32Array(WAVE_N * 3) };
  });
  const updateWaves = (time) => {
    for (const w of waves) {
      for (let i = 0; i < WAVE_N; i++) {
        const u = i / (WAVE_N - 1), x = lerp(-34, 34, u);
        const env = 0.35 + 0.65 * smooth(-34, -6, x) * (1 - 0.25 * smooth(10, 34, x));
        w.buf[i * 3] = x; w.buf[i * 3 + 1] = 0.5 + Math.sin(x * 0.28 - time * 1.6 + w.ph) * 2.1 * env; w.buf[i * 3 + 2] = -4;
      }
      w.g.setPositions(w.buf);
    }
  };

  // ----------------------------------------------------- STEP-UP + TRANSMISSION
  const dead = new Segs(), ink = new Segs();
  // step-up transformer
  ink.box(0, 3, -64, 9, 6, 6).ring(-2.6, 7, -64, 0.8, 16, 'y').ring(0, 7, -64, 0.8, 16, 'y').ring(2.6, 7, -64, 0.8, 16, 'y');
  for (const x of [-2.6, 0, 2.6]) ink.add(x, 6, -64, x, 7, -64);
  for (let i = -3; i <= 3; i++) ink.add(i * 1.1, 0, -67.2, i * 1.1, 6, -67.2);
  ink.box(0, 0.2, -64, 16, 0.4, 12);

  const TOWER_Z = [-96, -136, -176, -216];
  const SPAN = 40, SAG = 3.2;
  const ATT = [[-6.5, 20], [6.5, 20], [0, 26.5]]; // x, y of the three phases
  const towers = new Segs();
  const tower = (z) => {
    const w0 = 3.8, w1 = 0.9, h = 20;
    const leg = (sx, sz) => [[sx * w0, 0, z + sz * w0], [sx * w1, h, z + sz * w1]];
    const legs = [leg(-1, -1), leg(1, -1), leg(1, 1), leg(-1, 1)];
    for (const [a, b] of legs) towers.line(a, b);
    // x-bracing in 5 bays
    for (let i = 0; i < 5; i++) {
      const t0 = i / 5, t1 = (i + 1) / 5;
      const p = (leg4, t) => [lerp(leg4[0][0], leg4[1][0], t), lerp(leg4[0][1], leg4[1][1], t), lerp(leg4[0][2], leg4[1][2], t)];
      for (let k = 0; k < 4; k++) {
        const A = legs[k], B = legs[(k + 1) % 4];
        towers.line(p(A, t0), p(A, t1)); // leg piece
        towers.line(p(A, t0), p(B, t1)); towers.line(p(B, t0), p(A, t1));
        towers.line(p(A, t1), p(B, t1));
      }
    }
    // peak + shaft
    towers.line([0, h, z], [0, 29.5, z]);
    // cross arms
    towers.line([-6.5, 20, z], [6.5, 20, z]).line([-6.5, 20, z], [-0.9, 17.8, z]).line([6.5, 20, z], [0.9, 17.8, z]);
    towers.line([-0.9, 20, z + 0.9], [-6.5, 20, z]).line([0.9, 20, z + 0.9], [6.5, 20, z]);
    towers.line([0, 26.5, z], [0, 24, z]).line([-2.6, 24, z], [2.6, 24, z]).line([-2.6, 24, z], [-0.9, 20.5, z]).line([2.6, 24, z], [0.9, 20.5, z]);
    towers.line([0, 29.5, z], [0, 26.5, z]);
    // insulator strings
    for (const [x, y] of ATT) towers.line([x, y, z], [x, y - 0.3, z]);
    towers.box(0, 0.15, z, 9.5, 0.3, 9.5);
  };
  TOWER_Z.forEach(tower);
  // dead-end gantry at the substation: handled below
  segs(towers, mkMat(C.ink, 1.1, { opacity: 0.95 }));

  // conductors: plain faint line + travelling pulses, three phases
  const COLS = [C.live, C.red, C.blue];
  const spanPts = (att, zs) => {
    const pts = [];
    for (let s = 0; s < zs.length - 1; s++) {
      for (let i = 0; i < 24; i++) {
        const u = i / 24, z = lerp(zs[s], zs[s + 1], u);
        pts.push([att[0], att[1] - SAG * 4 * u * (1 - u) - 0.25, z]);
      }
    }
    pts.push([att[0], att[1] - 0.25, zs[zs.length - 1]]);
    return pts;
  };
  const lineZs = [-64, ...TOWER_Z, -246];
  ATT.forEach((att, k) => {
    const pts = spanPts(att, lineZs);
    // from the step-up transformer the conductor rises to the first tower
    baseLine(pts, C.dead, 1.4, 0.7);
    flowLine(pts, COLS[k], 2.1, 5, 33 + k * 3, 14 + k * 0.4);
  });
  // earth wire
  baseLine(spanPts([0, 29.2], lineZs), C.dead, 0.9, 0.5);

  // ----------------------------------------------------------- SUBSTATION
  const sub = new Segs(), subLive = new Segs();
  // fence + earth mat
  sub.poly([[-34, 0, -246], [34, 0, -246], [34, 0, -338], [-34, 0, -338]], true);
  for (let x = -30; x <= 30; x += 6) sub.add(x, 0.02, -248, x, 0.02, -336);
  for (let z = -250; z >= -336; z -= 6) sub.add(-32, 0.02, z, 32, 0.02, z);
  // incoming gantry (dead-end)
  const gantry = (z, w, h) => { ink.add(-w, 0, z, -w, h, z).add(w, 0, z, w, h, z).add(-w, h, z, w, h, z).add(-w, h - 2, z, w, h - 2, z); ink.add(-w, h, z, -w + 2, h - 2, z).add(w, h, z, w - 2, h - 2, z); };
  gantry(-250, 14, 15);
  gantry(-318, 14, 12);
  // busbars
  const bus = [];
  for (const x of [-6, 0, 6]) bus.push([[x, 11.5, -250], [x, 11.5, -318]]);
  // incoming: conductors drop from the last span down to the bus
  ATT.forEach((att, k) => {
    const x = [-6, 6, 0][k];
    const drop = [[att[0], att[1] - 0.25, -246], [x, 14, -250], [x, 11.5, -250]];
    baseLine(drop, C.dead, 1.4, 0.7);
  });
  bus.forEach(([a, b], k) => {
    baseLine([a, b], C.dead, 1.6, 0.7);
    flowLine([a, b], [C.red, C.live, C.blue][k], 2.2, 3, 12, 9);
  });
  // two power transformers with radiators and bushings
  for (const x of [-18, 18]) {
    ink.box(x, 3, -284, 8, 6, 7);
    for (let i = -3; i <= 3; i++) ink.box(x + (x < 0 ? -4.9 : 4.9), 3, -284 + i * 0.9, 0.5, 5, 0.5);
    for (const dx of [-2.4, 0, 2.4]) { ink.add(x + dx, 6, -284, x + dx, 8, -284); ink.ring(x + dx, 7.6, -284, 0.55, 14, 'y'); }
    // lead to the bus
    const lead = [[x - 2.4, 8, -284], [x < 0 ? -6 : 6, 11.5, -284]];
    baseLine(lead, C.dead, 1.1, 0.6);
    flowLine(lead, C.live, 1.6, 2, 6, 6);
  }
  // outgoing feeders A (to be worked on) and B (tie)
  const FA = [[-4, 11.5, -318], [-4, 9.5, -330], [-4, 1.5, -345]];
  const FB = [[4, 11.5, -318], [4, 9.5, -330], [4, 1.5, -345]];
  baseLine(FA, C.dead, 1.4, 0.7); baseLine(FB, C.dead, 1.4, 0.7);
  const feederA = flowLine(FA, C.live, 2.1, 3, 8, 8);
  const feederB = flowLine(FB, C.live, 2.1, 3, 8, 8);
  // switches: blade pivots at the breaker, driven by scroll
  const mkSwitch = (x, z) => {
    const g = new THREE.Group(); g.position.set(x, 9.5, z);
    const s = new Segs().add(0, 0, 0, 0, 2.6, 0); // closed: vertical
    const l = segs(s, mkMat(C.warm, 2.4, { opacity: 1 })); scene.remove(l); g.add(l);
    const base = new Segs().ring(0, 0, 0, 0.35, 12, 'x').ring(0, 2.6, 0, 0.35, 12, 'x');
    const b = segs(base, mkMat(C.ink, 1.2, { opacity: 1 })); scene.remove(b); g.add(b);
    scene.add(g); return g;
  };
  const swA = mkSwitch(-4, -330), swB = mkSwitch(4, -330);
  // earthing symbol under feeder A (lights red when earthed)
  const earthSegs = new Segs().line([-4, 1.5, -345], [-4, 0.2, -345]).line([-5.2, 0.2, -345], [-2.8, 0.2, -345]).line([-4.8, 0.02, -345], [-3.2, 0.02, -345]).line([-4.4, -0.2, -345], [-3.6, -0.2, -345]);
  const earthMat = mkMat(C.red, 2.2, { opacity: 0 });
  segs(earthSegs, earthMat);
  // sparks
  const spark = (() => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-4, 11, -330], 3));
    return g;
  })();

  segs(sub, mkMat(C.dead, 1.0, { opacity: 0.45 }));

  // ---------------------------------------------------------- DISTRIBUTION
  // overhead feeder on poles that gets "removed" as the cable goes in
  const POLE_X = -9;
  const poleZ = [-362, -392, -422, -452];
  const poles = new Segs();
  const pole = (z) => {
    poles.line([POLE_X, 0, z], [POLE_X, 11.5, z]).line([POLE_X - 3, 10.4, z], [POLE_X + 3, 10.4, z]).line([POLE_X - 3, 10.4, z], [POLE_X - 3, 10.9, z]).line([POLE_X + 3, 10.4, z], [POLE_X + 3, 10.9, z]).line([POLE_X, 11.5, z], [POLE_X, 11.9, z]);
    poles.line([POLE_X - 1.6, 10.4, z], [POLE_X, 9, z]).line([POLE_X + 1.6, 10.4, z], [POLE_X, 9, z]);
  };
  poleZ.forEach(pole);
  const polesLine = segs(poles, mkMat(C.ink, 1.1, { opacity: 1 }));
  const ohLines = [];
  [-3, 0, 3].forEach((dx, k) => {
    const pts = [[4, 1.5, -345], [POLE_X + dx * 0.0 + (k - 1) * 3, 10.9, -362]];
    const all = [[4, 1.5, -345]];
    const zs = [-345, ...poleZ];
    const run = [];
    // feeder B rises to pole line, then spans
    run.push([(k === 1 ? 4 : 4), 1.5, -345], [POLE_X + (k - 1) * 3, 10.9, -362]);
    for (let s = 0; s < poleZ.length - 1; s++) for (let i = 1; i <= 12; i++) { const u = i / 12; run.push([POLE_X + (k - 1) * 3, 10.9 - 1.0 * 4 * u * (1 - u), lerp(poleZ[s], poleZ[s + 1], u)]); }
    const base = baseLine(run, C.dead, 1.3, 0.7);
    const fl = flowLine(run, C.live, 2.0, 3, 14, 10);
    ohLines.push(base, fl);
  });
  // riser pole + underground cable
  const riserZ = -470;
  const riser = new Segs();
  riser.line([POLE_X, 0, riserZ], [POLE_X, 11.5, riserZ]).line([POLE_X - 3, 10.4, riserZ], [POLE_X + 3, 10.4, riserZ]);
  riser.line([POLE_X + 1.2, 0, riserZ], [POLE_X + 1.2, 10.2, riserZ]); // riser conduit
  segs(riser, mkMat(C.ink, 1.2, { opacity: 1 }));
  // the underground route is drawn from the substation fence so that the cable "replaces" the poles
  const UG = [[4, 1.5, -345], [4, -1.4, -352], [-6, -1.4, -352], [-6, -1.4, -498], [-9, -1.4, -503]];
  const ugBase = baseLine(UG, C.dead, 1.6, 0.35);
  const ugLive = flowLine(UG, C.live, 2.4, 4, 9, 12); ugLive.material.userData.baseOpacity = 1; ugLive.material.opacity = 0;
  // duct bank outline
  const duct = new Segs();
  for (let z = -352; z >= -498; z -= 7) duct.add(-6.7, -1.9, z, -5.3, -1.9, z).add(-6.7, -0.9, z, -5.3, -0.9, z);
  segs(duct, mkMat(C.dead, 0.9, { opacity: 0.4 }));
  // riser feeds from the old route's end: the overhead line ends here and is cut
  // RMU + pad transformer + LV
  const rmu = new Segs();
  rmu.box(-9, 1.5, -506, 4.2, 3, 2.4);
  rmu.add(-10.4, 0, -504.8, -10.4, 3, -504.8).add(-9, 0, -504.8, -9, 3, -504.8).add(-7.6, 0, -504.8, -7.6, 3, -504.8);
  rmu.box(-4.5, 1.0, -508, 2.6, 2, 2.2);
  segs(rmu, mkMat(C.ink, 1.2, { opacity: 1 }));
  const lv = [[-4.5, 1.2, -508], [-4.5, 0.2, -512], [14, 0.2, -512], [14, 4, -526]];
  baseLine(lv, C.dead, 1.1, 0.7);
  flowLine(lv, C.blue, 1.6, 2, 7, 7);

  // road
  const road = new Segs();
  for (const x of [-8, 8]) road.add(x, 0.02, -340, x, 0.02, -660);
  for (let z = -345; z > -660; z -= 9) road.add(0, 0.02, z, 0, 0.02, z - 4.5);
  segs(road, mkMat(C.dead, 1.0, { opacity: 0.5 }));

  // ----------------------------------------------------------------- HOMES
  const houses = [];
  const houseSegs = new Segs();
  const winGeo = new THREE.PlaneGeometry(1.6, 1.8);
  const HOUSE_Z = [-526, -552, -578, -604, -630, -656];
  for (const side of [-1, 1]) {
    HOUSE_Z.forEach((z, i) => {
      const x = side * 16.5, w = 11, d = 14, h = 7.5 + ((i * 5 + (side > 0 ? 3 : 0)) % 3) * 1.2;
      houseSegs.box(x, h / 2, z, w, h, d);
      houseSegs.box(x, h + 0.3, z, w + 0.4, 0.6, d + 0.4); // parapet
      // door + boundary wall
      houseSegs.poly([[side * 10.6, 0, z - 6], [side * 10.6, 2.2, z - 6], [side * 10.6, 2.2, z - 4.6], [side * 10.6, 0, z - 4.6]]);
      const mat = new THREE.MeshBasicMaterial({ color: C.warm, transparent: true, opacity: 0, depthWrite: false, fog: false });
      const grp = new THREE.Group(); grp.position.set(x - side * (w / 2 + 0.05), 0, z); grp.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2; scene.add(grp);
      for (let r = 0; r < 2; r++) for (let c = -1; c <= 1; c++) {
        if (r === 0 && c === 0) continue;
        const m = new THREE.Mesh(winGeo, mat); m.position.set(c * 3, 1.9 + r * 3.2 * (h > 8 ? 1 : 0.95), 0); grp.add(m);
      }
      houses.push({ mat, order: i + (side > 0 ? 0.5 : 0), z });
    });
  }
  segs(houseSegs, mkMat(C.ink, 1.1, { opacity: 0.9 }));

  // street lamps + soft glows
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); return t;
  })();
  const lampPos = [];
  const lamps = new Segs();
  for (let z = -520; z > -660; z -= 26) for (const x of [-7.4, 7.4]) {
    lamps.line([x, 0, z], [x, 7.4, z]).line([x, 7.4, z], [x * 0.6, 7.8, z]);
    lampPos.push(x * 0.6, 7.7, z);
  }
  segs(lamps, mkMat(C.ink, 1.0, { opacity: 0.9 }));
  const lampGeo = new THREE.BufferGeometry(); lampGeo.setAttribute('position', new THREE.Float32BufferAttribute(lampPos, 3));
  const lampMat = new THREE.PointsMaterial({ map: glowTex, color: 0xffcf6b, size: 5, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false });
  scene.add(new THREE.Points(lampGeo, lampMat));
  // window glow haze per house
  const glowPos = []; houses.forEach((h, i) => { glowPos.push(0, 0, 0); });
  const hazePts = [];
  for (const side of [-1, 1]) HOUSE_Z.forEach((z) => hazePts.push(side * 11.5, 3.6, z));
  const hazeGeo = new THREE.BufferGeometry(); hazeGeo.setAttribute('position', new THREE.Float32BufferAttribute(hazePts, 3));
  const hazeMat = new THREE.PointsMaterial({ map: glowTex, color: 0xffb64a, size: 13, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  scene.add(new THREE.Points(hazeGeo, hazeMat));

  // spark glow (breaker opening)
  const sparkMat = new THREE.PointsMaterial({ map: glowTex, color: 0xfff1b8, size: 14, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  scene.add(new THREE.Points(spark, sparkMat));

  // static structure lines (dead + ink collected above)
  segs(dead, mkMat(C.dead, 1.0, { opacity: 0.6 }));
  segs(ink, mkMat(C.ink, 1.2, { opacity: 1 }));

  // ------------------------------------------------------------------ DUST
  const DUST = coarse ? 380 : 900;
  const dustPos = new Float32Array(DUST * 3), dustSeed = new Float32Array(DUST);
  for (let i = 0; i < DUST; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 120; dustPos[i * 3 + 1] = Math.random() * 40; dustPos[i * 3 + 2] = 30 - Math.random() * 700; dustSeed[i] = Math.random();
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3)); dustGeo.setAttribute('seed', new THREE.BufferAttribute(dustSeed, 1));
  const dustMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPx: { value: dpr } },
    vertexShader: `
      attribute float seed; uniform float uTime; uniform float uPx; varying float vA;
      void main(){
        vec3 p = position; p.y += sin(uTime*.25 + seed*40.)*1.2; p.x += cos(uTime*.18 + seed*30.)*1.4;
        vec4 mv = modelViewMatrix*vec4(p,1.);
        float d = -mv.z;
        gl_PointSize = (1.2 + seed*2.2) * uPx * (60./max(d,8.));
        vA = (.25 + .75*seed) * smoothstep(260., 40., d) * (.55 + .45*sin(uTime*(.8+seed*2.) + seed*60.));
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: `varying float vA; void main(){ vec2 c = gl_PointCoord-.5; float a = smoothstep(.5,.0,length(c)); gl_FragColor = vec4(vec3(1.,.78,.25), a*vA*.8); }`,
  });
  scene.add(new THREE.Points(dustGeo, dustMat));

  // ------------------------------------------------------------ POST STACK
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.85, 0.65, 0.28);
  composer.addPass(bloom);
  const fx = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRush: { value: 0 }, uAspect: { value: 1 }, uFlash: { value: 0 }, uGrain: { value: coarse ? 0.016 : 0.026 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `
      varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uTime, uRush, uAspect, uFlash, uGrain;
      float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
      void main(){
        vec2 c = vUv-.5; float r2 = dot(c*vec2(uAspect,1.),c*vec2(uAspect,1.));
        float fringe = (.0006 + uRush*.0045) * (.4 + r2*3.);
        vec2 dir = normalize(c+1e-5);
        vec3 col;
        col.r = texture2D(tDiffuse, vUv + dir*fringe).r;
        col.g = texture2D(tDiffuse, vUv).g;
        col.b = texture2D(tDiffuse, vUv - dir*fringe).b;
        // streak: a little horizontal smear when moving fast
        if (uRush > .02) { vec3 s = vec3(0.); for(int i=-3;i<=3;i++){ s += texture2D(tDiffuse, vUv + vec2(float(i)*.004*uRush,0.)).rgb; } col = mix(col, s/7., clamp(uRush*.8,0.,.6)); }
        col *= 1. - smoothstep(.12,.75,r2)*.55;               // vignette
        col += (hash(vUv*vec2(1600.,900.)+uTime) - .5) * uGrain;   // grain
        col *= .985 + .015*sin(vUv.y*900.);                     // faint scan
        col += vec3(1.,.8,.3) * uFlash * .25;
        gl_FragColor = vec4(col, 1.);
      }`,
  });
  composer.addPass(new OutputPass());   // linear -> sRGB first, so grain and vignette act on what the eye sees
  composer.addPass(fx);

  // ----------------------------------------------------------------- STATE
  const routeAt = buildRouteTable();
  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
  const state = { z: ROUTE[0][0], px: 0, py: 0, rush: 0, energy: reduced ? 1 : 0, time: 0 };
  let sw = 0, swPrev = 0, flash = 0;

  function resize(w, h) {
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.resolution.set(w / 2, h / 2);
    camera.aspect = w / h; camera.fov = w / h < 0.8 ? 64 : 52; camera.updateProjectionMatrix();
    fx.uniforms.uAspect.value = w / h;
    lineMats.forEach((m) => m.resolution.set(w, h));
    dustMat.uniforms.uPx.value = renderer.getPixelRatio();
  }

  function frame(dt) {
    state.time += dt;
    const t = state.time, e = state.energy;
    // route
    routeAt(state.z, tmpA);
    routeAt(state.z - 16, tmpB);
    camera.position.copy(tmpA);
    camera.position.x += state.px * 1.4; camera.position.y += state.py * 0.7;
    camera.lookAt(tmpB.x + state.px * 2.2, tmpB.y - 0.4 + state.py * 1.0, tmpB.z);
    camera.rotation.z += state.px * -0.01 + state.rush * 0.01;

    // energy: dead conductors turn live
    for (const m of lineMats) {
      const speed = m.userData.speed;
      if (speed) {
        if (!reduced) m.dashOffset -= dt * speed;
        m.opacity = (m.userData.baseOpacity ?? 1) * e;
      }
    }
    ground.material.uniforms.uEnergy.value = e;
    bloom.strength = 0.25 + 0.7 * e;

    // generator
    const rotor = gen.userData.rotor; if (!reduced) rotor.rotation.z -= dt * 0.9;
    arcClock -= dt;
    if (!reduced && e > 0.9 && state.z > -80) { if (arcClock <= 0) { redrawArc(); arcClock = 0.07 + Math.random() * 0.3; arcMat.opacity = Math.random() < 0.55 ? 0.95 : 0; } }
    else arcMat.opacity = 0;
    const heroFade = smooth(-45, 10, state.z);
    if (!reduced) updateWaves(t); else if (!updateWaves.done) { updateWaves(0); updateWaves.done = true; }
    for (const w of waves) w.m.opacity = 0.85 * heroFade * e;

    // overhead out, underground in (project: overhead-to-underground conversion)
    const conv = smooth(-395, -455, state.z);
    for (const l of ohLines) {
      if (l.material.userData.speed) l.material.opacity = l.material.userData.baseOpacity * e * lerp(1, 0.0, conv);
      else l.material.opacity = 0.7 * lerp(1, 0.18, conv);
    }
    polesLine.material.opacity = lerp(1, 0.18, conv);
    ugLive.material.opacity = e * conv;
    ugBase.material.opacity = 0.2 + 0.4 * conv;

    // breaker: feeder A opens as the camera passes, tie closes, earth goes on
    const want = smooth(-296, -318, state.z);
    sw += (want - sw) * (1 - Math.exp(-dt * 6));
    swA.rotation.z = -sw * 0.9; swB.rotation.z = 0;
    feederA.material.opacity = e * lerp(1, 0.0, smooth(0.3, 0.8, sw));
    earthMat.opacity = smooth(0.7, 1, sw);
    if (swPrev < 0.5 && sw >= 0.5) flash = 1;
    swPrev = sw; flash = Math.max(0, flash - dt * 2.2);
    sparkMat.opacity = flash;
    fx.uniforms.uFlash.value = flash * 0.5;

    // homes light up one by one as we arrive
    const arrive = smooth(-495, -580, state.z);
    houses.forEach((h) => { const k = smooth(h.order / 6 * 0.7, h.order / 6 * 0.7 + 0.3, arrive); h.mat.opacity = 0.62 * k * (0.9 + 0.1 * Math.sin(t * 2 + h.z)); });
    lampMat.opacity = 0.6 * smooth(0.2, 0.8, arrive);
    hazeMat.opacity = 0.14 * arrive;

    dustMat.uniforms.uTime.value = t;
    fx.uniforms.uTime.value = reduced ? 0 : t;
    fx.uniforms.uRush.value = reduced ? 0 : state.rush;
    composer.render(dt);
  }

  return {
    resize, frame, state,
    setZ(z) { state.z = z; },
    setPointer(x, y) { state.px = x; state.py = y; },
    setRush(v) { state.rush = v; },
    setEnergy(v) { state.energy = v; },
    dispose() { renderer.dispose(); },
    debug: { bloom, fx, ground, dustMat, composer, scene, renderer },
  };
}
