// 3D scene for the landing page (Three.js, WebGL). Everything is built from geometry and
// canvas textures; no model files. motion.js drives it each frame with:
//   state.intro    0..1  progress through the intro (threads weave into cloth, then zoom)
//   state.story    0..10 position in the order story (enquiry .. despatch)
//   state.introVis / storyVis  which act is on screen
//   state.anchors  where on screen each act should draw (px), from the page layout
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js";

const C = {
  navy: "#1B3855",
  ivory: "#ECE8DC",
  lime: "#D4E02B",
  kora: "#d9d1bf",
};
const DYED = ["#1B3855", "#D4E02B", "#8a2b3b", "#2f7d7a"];

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeBack = (t) => {
  const c = 1.5;
  return t <= 0 ? 0 : 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};
const bounce = (t) => {
  const n = 7.5625, d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
};
// 1 inside [a, b], easing in over f before a and out over f after b.
const win = (s, a, b, f = 0.5) => Math.min(smooth(a - f, a, s), 1 - smooth(b, b + f, s));

function canvasTexture(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// ---------- Woven swatch: real over-under interlacing, built thread by thread ----------
const WEAVE = { n: 18, d: 0.15 };
const weaveGeo = {};
function threadGeometry(sign) {
  if (weaveGeo[sign]) return weaveGeo[sign];
  const { n, d } = WEAVE;
  const r = d * 0.34;
  const amp = r * 1.05;
  const half = ((n - 1) * d) / 2;
  const len = half + d * 0.85;
  const steps = n * 6;
  const pts = [];
  for (let k = 0; k <= steps; k++) {
    const y = -len + (2 * len * k) / steps;
    pts.push(new THREE.Vector3(0, y, sign * amp * Math.cos((Math.PI * (y + half)) / d)));
  }
  weaveGeo[sign] = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), steps * 2, r, 8, false);
  return weaveGeo[sign];
}

function makeSwatch(palette) {
  const { n, d } = WEAVE;
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 });
  const pattern = [0, 0, 0, 0, 1, 1, 2, 1, 1];
  const threads = [];
  for (let i = 0; i < n; i++) threads.push({ warp: true, i, sign: i % 2 ? -1 : 1, col: pattern[i % 9], delay: 0.04 + (i / n) * 0.5 });
  for (let j = 0; j < n; j++) threads.push({ warp: false, i: j, sign: j % 2 ? 1 : -1, col: pattern[(j + 3) % 9], delay: (j / n) * 0.5 + 0.02 });
  const meshes = {};
  for (const sign of [1, -1]) {
    const list = threads.filter((t) => t.sign === sign);
    const mesh = new THREE.InstancedMesh(threadGeometry(sign), mat, list.length);
    mesh.frustumCulled = false;
    list.forEach((t, idx) => {
      t.mesh = mesh;
      t.idx = idx;
      mesh.setColorAt(idx, new THREE.Color(palette[t.col]));
    });
    meshes[sign] = mesh;
    group.add(mesh);
  }
  const dummy = new THREE.Object3D();
  let lastA = -1, lastE = -1, lastD = null;
  // drop = true: threads fall from above into place (the design stage), instead of
  // flying in from the sides (the intro).
  function update(assembly, explode, drop = false) {
    if (Math.abs(assembly - lastA) < 1e-4 && Math.abs(explode - lastE) < 1e-4 && drop === lastD) return;
    lastA = assembly;
    lastE = explode;
    lastD = drop;
    for (const t of threads) {
      const e = easeOut(clamp((assembly - t.delay) / 0.45));
      const k = 1 - e;
      const pos = (t.i - (n - 1) / 2) * d;
      const side = t.i % 2 ? 1 : -1;
      if (drop) {
        dummy.position.set(t.warp ? pos : 0, (t.warp ? 0 : pos) + k * 4.2, k * 0.6);
        dummy.rotation.set(0, 0, t.warp ? 0 : -Math.PI / 2);
      } else if (t.warp) {
        dummy.position.set(pos, k * 5.5 * side, k * 1.8 + explode * 0.42);
        dummy.rotation.set(0, 0, k * 0.5 * side);
      } else {
        dummy.position.set(k * 5.5 * -side, pos, k * 1.8 - explode * 0.42);
        dummy.rotation.set(0, 0, -Math.PI / 2 + k * 0.5 * side);
      }
      dummy.updateMatrix();
      t.mesh.setMatrixAt(t.idx, dummy.matrix);
    }
    meshes[1].instanceMatrix.needsUpdate = true;
    meshes[-1].instanceMatrix.needsUpdate = true;
  }
  update(1, 0);
  return { group, update };
}

export function createScene(canvas, state) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0.35, 9);
  camera.lookAt(0, 0, 0);

  scene.add(new THREE.HemisphereLight(0xffffff, 0xcfc8b8, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(4, 6, 7);
  const rim = new THREE.DirectionalLight(0xdfe8ff, 1.1);
  rim.position.set(-6, 3, -4);
  const fill = new THREE.DirectionalLight(0xfff4dc, 0.7);
  fill.position.set(-4, -2, 6);
  scene.add(key, rim, fill);

  const rig = new THREE.Group(); // anchor on screen + pointer parallax
  scene.add(rig);

  // Soft contact shadow under whatever is on stage.
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(4.6, 2.2),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(256, 256, (g, w, h) => {
        const grd = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        grd.addColorStop(0, "rgba(27,56,85,0.5)");
        grd.addColorStop(0.45, "rgba(27,56,85,0.18)");
        grd.addColorStop(1, "rgba(27,56,85,0)");
        g.fillStyle = grd;
        g.fillRect(0, 0, w, h);
      }),
      transparent: true,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  rig.add(shadow);

  // The woven cloth: the intro, and the design stage of the story.
  const main = makeSwatch([C.navy, C.ivory, C.lime]);
  rig.add(main.group);

  // Yarn cones (kora grey, dyed during the dyeing stage).
  const yarnTex = canvasTexture(128, 256, (g, w, h) => {
    g.fillStyle = "#fff";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(0,0,0,0.13)";
    g.lineWidth = 1;
    for (let y = 0; y < h; y += 3) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y + 10);
      g.stroke();
      g.beginPath();
      g.moveTo(0, y + 10);
      g.lineTo(w, y);
      g.stroke();
    }
  });
  yarnTex.repeat.set(4, 1);
  const coneGeo = new THREE.LatheGeometry(
    [[0.06, -0.72], [0.46, -0.72], [0.48, -0.67], [0.44, -0.6], [0.26, 0.5], [0.2, 0.56], [0.12, 0.58]].map(([x, y]) => new THREE.Vector2(x, y)),
    56,
  );
  const coreGeo = new THREE.CylinderGeometry(0.085, 0.12, 1.62, 28, 1, true);
  const coreMat = new THREE.MeshStandardMaterial({ color: C.ivory, roughness: 0.6, side: THREE.DoubleSide });
  const kora = new THREE.Color(C.kora);
  const cones = DYED.map((hex, k) => {
    const mat = new THREE.MeshStandardMaterial({ color: kora.clone(), map: yarnTex, roughness: 0.92 });
    const g = new THREE.Group();
    const body = new THREE.Mesh(coneGeo, mat);
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.y = 0.06;
    g.add(body, core);
    rig.add(g);
    return { g, mat, dyed: new THREE.Color(hex), k };
  });

  // ---------- Office stages: enquiry, costing, order, design ----------
  // One process: cotton drops onto the buyer's request, becomes a yarn cone that is
  // weighed and priced, splits into the order's colours, and drops threads that weave
  // the design.
  const office = new THREE.Group();
  rig.add(office);
  const yarnCone = (hex) => {
    const mat = new THREE.MeshStandardMaterial({ color: hex, map: yarnTex, roughness: 0.92 });
    const g = new THREE.Group();
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.y = 0.06;
    g.add(new THREE.Mesh(coneGeo, mat), core);
    office.add(g);
    return g;
  };

  // Enquiry card: the buyer's request with a fabric photo and colours.
  const cardTex = canvasTexture(640, 420, (g, w, h) => {
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, w, h);
    g.fillStyle = C.lime;
    g.fillRect(0, 0, w, 14);
    g.fillStyle = C.navy;
    g.font = "700 34px 'Space Grotesk', system-ui, sans-serif";
    g.fillText("Buyer request", 36, 72);
    const rows = [["BUYER", "Buyer A"], ["FABRIC", '58" cotton shirting'], ["COLOURS", ""], ["ORDER", "Design 2417"]];
    rows.forEach(([k, v], i) => {
      const y = 122 + i * 66;
      g.fillStyle = "#4c6176";
      g.font = "500 17px 'IBM Plex Mono', monospace";
      g.fillText(k, 36, y);
      g.fillStyle = C.navy;
      g.font = "500 24px 'IBM Plex Sans', system-ui, sans-serif";
      g.fillText(v, 36, y + 30);
      g.fillStyle = "rgba(27,56,85,.12)";
      g.fillRect(36, y + 42, 320, 2);
    });
    [C.navy, C.lime, C.ivory].forEach((c, i) => {
      g.fillStyle = c;
      g.beginPath();
      g.arc(50 + i * 36, 122 + 2 * 66 + 20, 13, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(27,56,85,.3)";
      g.lineWidth = 2;
      g.stroke();
    });
    const px = 400, py = 100, ps = 200;
    const bands = [C.navy, C.navy, C.ivory, C.lime, C.ivory];
    for (let i = 0; i < 10; i++)
      for (let j = 0; j < 10; j++) {
        const a = new THREE.Color(bands[i % 5]), b = new THREE.Color(bands[j % 5]);
        g.fillStyle = "#" + a.lerp(b, 0.5).getHexString();
        g.fillRect(px + (i * ps) / 10, py + (j * ps) / 10, ps / 10 + 1, ps / 10 + 1);
      }
    g.strokeStyle = "rgba(27,56,85,.25)";
    g.lineWidth = 2;
    g.strokeRect(px, py, ps, ps);
    g.fillStyle = "#4c6176";
    g.font = "500 16px 'IBM Plex Mono', monospace";
    g.fillText("FABRIC PHOTO", px, py + ps + 30);
  });
  cardTex.wrapS = cardTex.wrapT = THREE.ClampToEdgeWrapping;
  const card = new THREE.Group();
  const cardFace = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.7), new THREE.MeshStandardMaterial({ map: cardTex, roughness: 0.75 }));
  cardFace.position.z = 0.026;
  card.add(new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.7, 0.05), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.7 })), cardFace);
  office.add(card);

  // Cotton boll: soft lobes on a brown calyx.
  const fluffGeo = new THREE.SphereGeometry(0.3, 48, 32);
  {
    const p = fluffGeo.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      v.multiplyScalar(1 + 0.08 * Math.sin(v.x * 23) * Math.sin(v.y * 19) * Math.sin(v.z * 21) + 0.04 * Math.sin(v.x * 61 + v.y * 47));
      p.setXYZ(i, v.x, v.y, v.z);
    }
    fluffGeo.computeVertexNormals();
  }
  const cotton = new THREE.Group();
  const fluffMat = new THREE.MeshStandardMaterial({ color: "#fdfcf7", roughness: 1, emissive: "#ffffff", emissiveIntensity: 0.08 });
  [[0, 0.12, 0, 1.05], [0.27, 0, 0.08, 0.85], [-0.27, 0, 0.08, 0.85], [0, 0.02, -0.25, 0.85], [0, -0.04, 0.27, 0.82]].forEach(([x, y, z, k]) => {
    const m = new THREE.Mesh(fluffGeo, fluffMat);
    m.position.set(x, y, z);
    m.scale.setScalar(k);
    cotton.add(m);
  });
  const calyxMat = new THREE.MeshStandardMaterial({ color: "#6b5236", roughness: 0.9 });
  const leafGeo = new THREE.ConeGeometry(0.07, 0.42, 6);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const leaf = new THREE.Mesh(leafGeo, calyxMat);
    leaf.position.set(Math.cos(a) * 0.2, -0.24, Math.sin(a) * 0.2);
    leaf.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(a), -0.7, Math.sin(a)).normalize());
    cotton.add(leaf);
  }
  office.add(cotton);

  // Costing: the yarn cone is weighed and priced on a scale with a live display.
  const costCone = yarnCone(C.kora);
  const weigh = new THREE.Group();
  const scaleMat = new THREE.MeshStandardMaterial({ color: C.navy, roughness: 0.4, metalness: 0.35 });
  const steelMat = new THREE.MeshStandardMaterial({ color: "#c9d2da", roughness: 0.25, metalness: 0.75 });
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.06, 56), steelMat);
  plate.position.y = 0.25;
  const dispCanvas = document.createElement("canvas");
  dispCanvas.width = 384;
  dispCanvas.height = 88;
  const dctx = dispCanvas.getContext("2d");
  const dispTex = new THREE.CanvasTexture(dispCanvas);
  dispTex.colorSpace = THREE.SRGBColorSpace;
  let dispLast = "";
  const setDisplay = (w) => {
    const kg = (0.155 * w).toFixed(3), rs = (134.83 * w).toFixed(2);
    if (kg + rs === dispLast) return;
    dispLast = kg + rs;
    dctx.fillStyle = "#0f2236";
    dctx.fillRect(0, 0, 384, 88);
    dctx.fillStyle = C.lime;
    dctx.font = "500 30px 'IBM Plex Mono', monospace";
    dctx.textAlign = "left";
    dctx.fillText(kg + " kg", 20, 57);
    dctx.textAlign = "right";
    dctx.fillText("\u20b9" + rs, 364, 57);
    dispTex.needsUpdate = true;
  };
  setDisplay(0);
  const display = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.344), new THREE.MeshBasicMaterial({ map: dispTex }));
  display.position.set(0, -0.01, 0.652);
  weigh.add(new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.4, 1.3), scaleMat), plate, display);
  office.add(weigh);

  // Order: the cone splits into the order's colours, each on a column of its metres.
  const colGeo = new THREE.BoxGeometry(0.78, 1, 0.78);
  colGeo.translate(0, 0.5, 0);
  const colMat = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.55 });
  const COL_BASE = -1.3;
  const order = [
    { hex: C.navy, m: 4800, x: -1.1 },
    { hex: C.lime, m: 3600, x: 0 },
    { hex: "#e6e1d2", m: 3600, x: 1.1 },
  ].map((o) => {
    const col = new THREE.Mesh(colGeo, colMat);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.06, 0.8), new THREE.MeshStandardMaterial({ color: o.hex, roughness: 0.6 }));
    office.add(col, cap);
    return { ...o, H: (o.m / 4800) * 1.5, col, cap, cone: yarnCone(o.hex), pos: new THREE.Vector3() };
  });

  // Design: threads drop from the three cones into the weave.
  const SW_Y = -0.45, SW_SC = 0.74;
  const topCone = (k) => new THREE.Vector3((k - 1) * 0.95, 1.55, -0.1);
  const dropMats = order.map((o) => new THREE.MeshStandardMaterial({ color: o.hex, roughness: 0.7, transparent: true, opacity: 0 }));
  const dropLines = new THREE.Group();
  office.add(dropLines);
  order.forEach((o, k) => {
    for (let m = 0; m < 3; m++) {
      const from = topCone(k).add(new THREE.Vector3((m - 1) * 0.1, -0.34, 0.05));
      const to = new THREE.Vector3((k - 1) * 0.72 + (m - 1) * 0.22, SW_Y + 1.38 * SW_SC, 0.05);
      dropLines.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(from, to), 1, 0.012, 5), dropMats[k]));
    }
  });

  // ---------- Callouts: HTML labels pinned to points on the 3D objects ----------
  const labelHost = document.createElement("div");
  labelHost.className = "scene-labels";
  labelHost.setAttribute("aria-hidden", "true");
  document.body.appendChild(labelHost);
  const labels = [];
  // only: "desk" = wide screens only, "mob" = phones only (fewer, shorter callouts).
  const label = (obj, at, a, b, title, value, side = "r", only = "") => {
    const el = document.createElement("div");
    el.className = "lbl " + side;
    el.innerHTML = `<span class="lbl-card"><small>${title}</small><b>${value}</b></span>`;
    labelHost.appendChild(el);
    labels.push({ el, card: el.firstChild, obj, at: new THREE.Vector3(...at), a, b, side, only, cur: side, w: 0, on: false });
  };

  // Warping beam: barrel of wound warp, flanges and axle.
  const beam = new THREE.Group();
  rig.add(beam);
  const spin = new THREE.Group();
  beam.add(spin);
  const beamTex = canvasTexture(64, 512, (g, w, h) => {
    const bands = [0, 0, 0, 3, 1, 3, 0, 0, 0, 2, 1, 2];
    const bh = h / bands.length;
    bands.forEach((b, i) => {
      g.fillStyle = DYED[b];
      g.fillRect(0, i * bh, w, bh);
    });
    g.fillStyle = "rgba(255,255,255,0.18)";
    for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1);
  });
  const barrelMat = new THREE.MeshPhysicalMaterial({ map: beamTex, roughness: 0.85, clearcoat: 0, clearcoatRoughness: 0.2 });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 2.7, 56, 1, true), barrelMat);
  barrel.rotation.z = Math.PI / 2;
  const metal = new THREE.MeshStandardMaterial({ color: C.navy, roughness: 0.32, metalness: 0.55 });
  const flangeGeo = new THREE.CylinderGeometry(0.64, 0.64, 0.07, 56);
  for (const x of [-1.39, 1.39]) {
    const f = new THREE.Mesh(flangeGeo, metal);
    f.rotation.z = Math.PI / 2;
    f.position.x = x;
    spin.add(f);
  }
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 2.72, 32), new THREE.MeshStandardMaterial({ color: "#8d9aa6", roughness: 0.4, metalness: 0.6 }));
  core.rotation.z = Math.PI / 2;
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.3, 16), new THREE.MeshStandardMaterial({ color: "#9aa5b1", roughness: 0.35, metalness: 0.7 }));
  axle.rotation.z = Math.PI / 2;
  spin.add(barrel, core, axle);

  // Warp threads running from the cones (creel) to the beam.
  const BEAM_POS = new THREE.Vector3(0, -0.2, 0.25);
  const creel = (k) => new THREE.Vector3((k - 1.5) * 0.82, 0.78, -1.75);
  const threadMats = DYED.map((hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.7, transparent: true, opacity: 0 }));
  const warpLines = new THREE.Group();
  rig.add(warpLines);
  DYED.forEach((_, k) => {
    for (let m = 0; m < 3; m++) {
      const from = creel(k).add(new THREE.Vector3(0, 0.36, 0));
      const to = new THREE.Vector3((k - 1.5) * 0.62 + (m - 1) * 0.14, BEAM_POS.y + 0.34, BEAM_POS.z - 0.05);
      const mid = from.clone().lerp(to, 0.5).add(new THREE.Vector3(0, 0.25, 0));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, mid, to), 24, 0.011, 5), threadMats[k]);
      warpLines.add(tube);
    }
  });

  // Sizing trough.
  const trough = new THREE.Group();
  rig.add(trough);
  const tub = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.42, 0.95), new THREE.MeshStandardMaterial({ color: "#a9b8c6", roughness: 0.35, metalness: 0.45 }));
  const liquid = new THREE.Mesh(new THREE.PlaneGeometry(2.95, 0.85), new THREE.MeshStandardMaterial({ color: "#dfeaee", roughness: 0.15, metalness: 0.1 }));
  liquid.rotation.x = -Math.PI / 2;
  liquid.position.y = 0.212;
  trough.add(tub, liquid);

  // Cloth coming off the beam (hangs from the beam, grows while weaving, ripples in washing).
  const clothTex = canvasTexture(256, 256, (g, w, h) => {
    const warp = [0, 0, 0, 0, 4, 1, 4, 3, 3, 4, 2, 4];
    const weft = [0, 0, 0, 4, 4, 1, 1, 4, 3, 3, 4, 4];
    const pal = [...DYED, C.ivory];
    const cw = w / warp.length, ch = h / weft.length;
    for (let i = 0; i < warp.length; i++)
      for (let j = 0; j < weft.length; j++) {
        const a = new THREE.Color(pal[warp[i]]), b = new THREE.Color(pal[weft[j]]);
        g.fillStyle = "#" + a.clone().lerp(b, 0.5).getHexString();
        g.fillRect(i * cw, j * ch, cw + 1, ch + 1);
      }
    g.fillStyle = "rgba(255,255,255,0.08)";
    for (let x = 0; x < w; x += 2) g.fillRect(x, 0, 1, h);
    g.fillStyle = "rgba(0,0,0,0.06)";
    for (let y = 0; y < h; y += 2) g.fillRect(0, y, w, 1);
  });
  const CLOTH_W = 2.6, CLOTH_L = 2.05, RX = 3, RY = (CLOTH_L / CLOTH_W) * RX;
  const clothGeo = new THREE.PlaneGeometry(CLOTH_W, CLOTH_L, 40, 40);
  clothGeo.translate(0, -CLOTH_L / 2, 0);
  const basePos = clothGeo.attributes.position.array.slice();
  const clothMat = new THREE.MeshStandardMaterial({ map: clothTex, roughness: 0.88, side: THREE.DoubleSide });
  const cloth = new THREE.Mesh(clothGeo, clothMat);
  const clothG = new THREE.Group();
  clothG.position.set(0, -0.34, 0.14);
  clothG.rotation.x = -1.12;
  clothG.add(cloth);
  beam.add(clothG);

  // Mending: an inspection bar sweeps the cloth and clears the faults.
  const scanBar = new THREE.Mesh(new THREE.BoxGeometry(CLOTH_W + 0.1, 0.035, 0.05), new THREE.MeshBasicMaterial({ color: C.lime }));
  scanBar.position.z = 0.05;
  clothG.add(scanBar);
  const faultMat = new THREE.MeshStandardMaterial({ color: "#c0392b", roughness: 0.4, emissive: "#5a0f0a" });
  const faults = [[-0.8, -0.45], [0.5, -0.75], [-0.2, -1.1], [0.9, -1.4], [-0.6, -1.75]].map(([x, y]) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), faultMat);
    m.position.set(x, y, 0.04);
    clothG.add(m);
    return m;
  });

  // Washing water.
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 3.2),
    new THREE.MeshStandardMaterial({ color: "#9fc3d2", roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  water.rotation.x = -Math.PI / 2;
  rig.add(water);

  // Bales for despatch.
  const baleTex = canvasTexture(256, 160, (g, w, h) => {
    g.fillStyle = "#e4dac3";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(120,100,60,0.12)";
    for (let i = 0; i < 900; i++) g.fillRect(Math.random() * w, Math.random() * h, 2, 1);
    g.fillStyle = C.navy;
    g.fillRect(w * 0.22, 0, 10, h);
    g.fillRect(w * 0.74, 0, 10, h);
    g.fillStyle = C.lime;
    g.fillRect(w * 0.36, h * 0.3, w * 0.28, h * 0.4);
    g.fillStyle = C.navy;
    for (let k = 0; k < 3; k++) g.fillRect(w * 0.39, h * (0.37 + k * 0.1), w * (0.22 - k * 0.05), 4);
  });
  const baleMat = new THREE.MeshStandardMaterial({ map: baleTex, roughness: 0.95 });
  const baleGeo = new THREE.BoxGeometry(1.15, 0.72, 0.8);
  const BALE_REST = [[-0.62, -1.0, 0, 0.06], [0.62, -1.0, 0.05, -0.05], [0, -0.27, 0.02, 0.12]];
  const bales = BALE_REST.map(() => {
    const m = new THREE.Mesh(baleGeo, baleMat);
    rig.add(m);
    return m;
  });

  // Callouts per stage (sample figures, same as the costing and design samples on the page).
  label(card, [1.3, 0.4, 0], 0.16, 0.62, "Buyer", "Buyer A", "r", "desk");
  label(cotton, [0.42, 0.12, 0], 0.2, 0.62, "Fabric sample", "58\u2033 cotton shirting", "r");
  label(card, [0, -0.86, 0.03], 0.3, 0.62, "New order", "Design 2417 created", "b");
  label(costCone, [0.42, 0.25, 0], 0.92, 1.45, "Warp \u00b7 60s, reed 96", "0.073 kg per metre", "r", "desk");
  label(costCone, [0.46, -0.35, 0], 0.98, 1.45, "Weft \u00b7 40s, pick 72", "0.082 kg per metre", "r", "desk");
  label(costCone, [0, 0.7, 0], 0.92, 1.45, "Warp + weft", "0.155 kg per metre", "t", "mob");
  label(weigh, [0, -0.22, 0.66], 1.05, 1.45, "Cost with GST", "\u20b9134.83 per metre", "b");
  ["Navy", "Lime", "Ivory"].forEach((name, k) => label(order[k].cone, [0, 0.72, 0], 1.95 + k * 0.03, 2.45, name, order[k].m.toLocaleString("en-IN") + " m", "t"));
  label(order[1].col, [0, 0, 0.42], 2.02, 2.45, "Order costing", "12,000 m at order-date rates", "b");
  label(main.group, [1.42, 0.62, 0], 2.95, 3.4, "Warp order", "Navy 40 \u00b7 Ivory 12 \u00b7 Lime 6 \u00b7 Ivory 12", "r", "desk");
  label(main.group, [1.42, -0.3, 0], 3.0, 3.4, "Weft order", "Navy 32 \u00b7 Ivory 10 \u00b7 Lime 6 \u00b7 Ivory 10", "r", "desk");
  label(main.group, [0, -1.45, 0], 3.05, 3.4, "Design report", "Fabric preview and yarn kg by colour", "b");

  const lv = new THREE.Vector3();
  function placeLabels(s, on, mobile = false) {
    const vw = innerWidth, vh = innerHeight;
    for (const L of labels) {
      const fits = L.only === "desk" ? !mobile : L.only === "mob" ? mobile : true;
      const v = on && fits && L.obj.visible ? win(s, L.a, L.b, 0.14) : 0;
      if (v < 0.01) {
        if (L.on) {
          L.el.style.visibility = "hidden";
          L.on = false;
        }
        continue;
      }
      if (!L.on) {
        L.el.style.visibility = "visible";
        L.on = true;
        if (!L.w) L.w = L.card.offsetWidth;
      }
      lv.copy(L.at);
      L.obj.localToWorld(lv);
      lv.project(camera);
      const x = ((lv.x + 1) / 2) * vw, y = ((1 - lv.y) / 2) * vh;
      // Keep side callouts on screen: flip to the other side when they would overflow.
      let side = L.side;
      if (side === "r" && x + 22 + L.w > vw - 8) side = "l";
      else if (side === "l" && x - 22 - L.w < 8) side = "r";
      if (side !== L.cur) {
        L.el.className = "lbl " + side;
        L.cur = side;
      }
      L.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      L.el.style.opacity = v.toFixed(3);
    }
  }

  // ---------- Layout ----------
  let viewH = 1, viewW = 1;
  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, state.mobile ? 1.5 : 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    viewH = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
    viewW = viewH * camera.aspect;
  }
  resize();

  // Screen px box -> world position and a scale that fits a ~3.6 x 3.4 unit object.
  function place(a, fitW = 3.6) {
    const vw = innerWidth, vh = innerHeight;
    const box = a || { cx: vw * 0.7, cy: vh * 0.55, w: vw * 0.45, h: vh * 0.7 };
    const x = (box.cx / vw - 0.5) * viewW;
    const y = -(box.cy / vh - 0.5) * viewH;
    const sc = clamp(Math.min(((box.h / vh) * viewH) / 3.4, ((box.w / vw) * viewW) / fitW), 0.36, 1.15);
    return { x, y, sc };
  }

  const tmpC = new THREE.Color();
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
  let lastRipple = -1;
  const t0 = performance.now() / 1000;

  function setCloth(amp, time) {
    if (amp < 0.0005 && lastRipple < 0.0005) return;
    lastRipple = amp;
    const pos = clothGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = basePos[i * 3], y = basePos[i * 3 + 1];
      const z = amp * (Math.sin(x * 2.3 + time * 2.4) * Math.sin(y * 2.9 - time * 1.8) + 0.45 * Math.sin(x * 5.1 - y * 3.7 + time * 3.1));
      pos.setZ(i, z);
    }
    pos.needsUpdate = true;
    clothGeo.computeVertexNormals();
  }

  function show(obj, v) {
    obj.visible = v > 0.002;
    return obj.visible;
  }

  function render(st) {
    const time = st.time;
    const assembly = smooth(0, 1, (performance.now() / 1000 - t0 - 0.2) / 2.6);
    const introMode = st.introVis >= st.storyVis;
    const anchors = st.anchors || {};

    // Pointer parallax.
    rig.rotation.y += (st.px * 0.14 - rig.rotation.y) * 0.05;
    rig.rotation.x += (st.py * 0.06 - rig.rotation.x) * 0.05;

    if (introMode) {
      // ---- Act 1: threads fly in and weave, then the camera dives into the weave ----
      const p = st.intro;
      const a = place(anchors.intro);
      const dive = st.mobile ? 0 : smooth(0.3, 1, p);
      const centre = place({ cx: innerWidth / 2, cy: innerHeight * 0.55, w: innerWidth, h: innerHeight });
      rig.position.set(lerp(a.x, centre.x, dive), lerp(a.y, centre.y, dive), 0);
      rig.scale.setScalar(a.sc);
      const z = smooth(0.05, 0.95, p);
      main.update(assembly, 0);
      show(main.group, 1);
      main.group.position.set(0, Math.sin(time * 1.1) * 0.05 * (1 - z), 0);
      main.group.rotation.set(
        lerp(-0.6, -0.04, z) + Math.sin(time * 0.6) * 0.04 * (1 - z),
        lerp(0.62, 0.04, z) + Math.sin(time * 0.4) * 0.09 * (1 - z),
        lerp(-0.2, 0, z),
      );
      main.group.scale.setScalar(st.mobile ? 1 + p * 0.25 : lerp(1, 3.6, Math.pow(smooth(0.35, 1, p), 1.6)));
      shadow.visible = true;
      shadow.position.set(0, st.mobile ? -1.55 : -1.75, 0);
      shadow.material.opacity = 0.5 * (1 - z);
      for (const o of [office, beam, trough, warpLines, water, ...bales]) o.visible = false;
      for (const c of cones) c.g.visible = false;
      renderer.render(scene, camera);
      placeLabels(0, false);
      return;
    }

    // ---- Act 3: the order story, one stage at a time ----
    const s = st.story;
    const a = place(anchors.story, st.mobile ? 3.3 : 4.2);
    rig.position.set(a.x, a.y, 0);
    rig.scale.setScalar(a.sc);
    const float = Math.sin(time * 1.1) * 0.04;
    shadow.visible = true;
    shadow.position.set(0, lerp(-1.3, -1.6, smooth(3.4, 3.9, s)), 0.1);
    shadow.material.opacity = 0.4;

    // ---- Stages 1-4: one process from cotton to the woven design ----
    office.visible = s < 3.7;
    if (office.visible) {
      // 01 Enquiry: the buyer's request card; cotton drops onto its fabric photo.
      const cardIn = 1 - smooth(0.55, 0.95, s);
      if (show(card, cardIn)) {
        card.position.set(0, -0.6 - (1 - cardIn) * 0.7, 0.2);
        card.rotation.set(-1.0, -0.14, 0);
        card.scale.setScalar(lerp(0.55, 1, easeOut(cardIn)));
      }
      const photo = v1.set(0.75, 0.1, 0.34).applyEuler(card.rotation).multiplyScalar(card.scale.x).add(card.position);
      const drop = smooth(0.02, 0.32, s);
      const cottonOut = 1 - smooth(0.6, 0.84, s);
      if (show(cotton, drop > 0.001 ? cottonOut : 0)) {
        cotton.position.set(photo.x, photo.y + 0.28 + (1 - bounce(drop)) * 3.4, photo.z);
        cotton.rotation.set(0.25, time * 0.35, 0);
        cotton.scale.setScalar(lerp(0.2, 1, easeOut(cottonOut)));
      }

      // 02 Costing: the cotton becomes a yarn cone, which drops onto the scale and is priced.
      const weighIn = win(s, 0.85, 1.45, 0.35);
      if (show(weigh, weighIn)) {
        weigh.position.set(0, -0.95 - (1 - easeOut(weighIn)) * 1.8, 0.15);
        weigh.rotation.set(0.22, -0.2, 0);
        setDisplay(smooth(0.9, 1.06, s));
      }
      const plateTop = v2.set(0, 0.28, 0).applyEuler(weigh.rotation).add(weigh.position);
      const coneIn = smooth(0.62, 0.84, s);
      const coneOut = 1 - smooth(1.5, 1.66, s);
      const fall = smooth(0.84, 1.02, s);
      const restY = plateTop.y + 0.72 * 0.8;
      if (show(costCone, Math.min(coneIn, coneOut))) {
        costCone.position.set(lerp(photo.x, plateTop.x, easeOut(fall)), lerp(photo.y + 0.5, restY, bounce(fall)), lerp(photo.z, plateTop.z, fall));
        costCone.scale.setScalar(0.8 * easeBack(coneIn));
        costCone.rotation.set(0, time * 0.4, 0);
      }

      // 03 Order: the cone splits into the order's colours, each riding a column of its metres.
      const split = smooth(1.5, 1.68, s);
      const toCol = smooth(1.6, 1.98, s);
      const toTop = smooth(2.5, 2.85, s);
      const exit = 1 - smooth(3.25, 3.6, s);
      order.forEach((o, k) => {
        const rise = smooth(1.62 + k * 0.06, 2.0 + k * 0.06, s) * (1 - smooth(2.5, 2.8, s));
        const hNow = Math.max(o.H * easeOut(rise), 0.001);
        if (show(o.col, rise)) {
          o.col.position.set(o.x, COL_BASE, 0);
          o.col.scale.set(1, hNow, 1);
        }
        if (show(o.cap, rise)) o.cap.position.set(o.x, COL_BASE + hNow + 0.03, 0);
        if (!show(o.cone, Math.min(split, exit))) return;
        o.pos.set(plateTop.x, restY, plateTop.z)
          .lerp(v3.set(o.x, COL_BASE + hNow + 0.06 + 0.72 * 0.6, 0), easeOut(toCol))
          .lerp(topCone(k), easeOut(toTop));
        o.cone.position.copy(o.pos);
        o.cone.position.y += float * toTop;
        o.cone.scale.setScalar(lerp(lerp(0.8, 0.6, toCol), 0.46, toTop) * easeBack(split) * easeOut(exit));
        o.cone.rotation.set(0, time * 0.5 + k, 0);
      });

      // 04 Design: threads drop from the cones and weave the cloth.
      const lines = win(s, 2.85, 3.25, 0.22);
      if (show(dropLines, lines)) dropMats.forEach((m) => (m.opacity = lines));
    }
    const weave = smooth(2.62, 3.08, s);
    const swOut = 1 - smooth(3.25, 3.6, s);
    if (show(main.group, weave > 0.001 ? swOut : 0)) {
      main.update(weave, 0, true);
      main.group.position.set(0, SW_Y + float * 0.5 * weave, 0.1);
      main.group.rotation.set(-0.1, lerp(0.35, 0.06, weave), 0);
      main.group.scale.setScalar(SW_SC * easeOut(swOut));
    }

    // Cones: appear grey, get dyed, then move to the creel behind the beam.
    const cv = win(s, 3.95, 7.1, 0.4);
    const toCreel = smooth(4.5, 5.0, s);
    for (const c of cones) {
      if (!show(c.g, cv)) continue;
      const e = easeBack(clamp(cv * 1.05));
      const row = new THREE.Vector3((c.k - 1.5) * 0.95, -0.3, 0.2);
      const pos = row.lerp(creel(c.k), toCreel);
      c.g.position.set(pos.x, pos.y - (1 - easeOut(cv)) * 1.4 + float * (1 - toCreel), pos.z);
      c.g.scale.setScalar(lerp(0.95, 0.6, toCreel) * e);
      c.g.rotation.set(lerp(0, 0.45, toCreel), time * 0.5 + c.k, 0);
      const dye = smooth(3.8 + c.k * 0.08, 4.1 + c.k * 0.08, s);
      c.mat.color.copy(tmpC.copy(kora).lerp(c.dyed, dye));
    }

    // Warp threads from creel to beam.
    const tv = win(s, 5.0, 6.1, 0.35);
    if (show(warpLines, tv)) threadMats.forEach((m) => (m.opacity = tv));

    // Beam: fills with warp while warping, gets glossy in sizing, feeds the loom.
    const bv = win(s, 5.0, 9.25, 0.55);
    if (show(beam, bv)) {
      beam.position.set(BEAM_POS.x, BEAM_POS.y - (1 - easeOut(bv)) * 1.4, BEAM_POS.z);
      beam.scale.setScalar(easeBack(clamp(bv)));
      spin.rotation.x = s * 2.4;
      const fillR = lerp(0.62, 1, smooth(4.9, 5.8, s));
      barrel.scale.set(fillR, 1, fillR);
      const size = smooth(5.65, 6.2, s);
      barrelMat.roughness = lerp(0.85, 0.3, size);
      barrelMat.clearcoat = size;

      // Cloth grows off the beam while weaving.
      const grow = smooth(6.55, 7.35, s);
      if (show(clothG, grow)) {
        cloth.scale.y = Math.max(grow, 0.001);
        clothTex.repeat.set(RX, RY * grow);
        clothTex.offset.y = RY - RY * grow;
        setCloth(0.16 * win(s, 7.75, 8.25, 0.4), time);
        // Mending: the bar sweeps down the cloth; faults clear as it passes.
        const mend = win(s, 8.6, 9.3, 0.25);
        const barY = lerp(-0.05, -CLOTH_L * grow + 0.05, clamp((s - 8.45) / 0.85));
        if (show(scanBar, mend)) scanBar.position.y = barY;
        const fv = win(s, 8.3, 9.4, 0.3);
        faults.forEach((m) => {
          const left = clamp((barY - m.position.y) / 0.12);
          const v = fv * (s < 8.45 ? 1 : left);
          if (show(m, v)) m.scale.setScalar(easeBack(v));
        });
      }
    }

    // Sizing trough rises under the beam.
    const trv = win(s, 5.8, 6.25, 0.4);
    if (show(trough, trv)) trough.position.set(0, lerp(-2.8, BEAM_POS.y - 0.42, easeOut(trv)), BEAM_POS.z);

    // Washing water.
    const wav = win(s, 7.75, 8.3, 0.45);
    if (show(water, wav)) {
      water.position.set(0, lerp(-3, -1.45, easeOut(wav)), 1.25);
      water.material.opacity = 0.55 * wav;
    }

    // Despatch: bales drop in and stack.
    bales.forEach((b, k) => {
      const bk = smooth(9.25 + k * 0.18, 9.7 + k * 0.18, s);
      if (!show(b, bk)) return;
      const [x, y, z, ry] = BALE_REST[k];
      b.position.set(x, y + (1 - bounce(bk)) * 3.6, z + 0.3);
      b.rotation.set(0, ry + (1 - bk) * 0.6, 0);
    });

    renderer.render(scene, camera);
    placeLabels(s, true, st.mobile);
  }

  canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
  return { render, resize };
}
