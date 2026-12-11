// Estadio: pista, foso, vallas, gradas con público procedural, vallas publicitarias y marcador.
import * as THREE from 'three';

export const LANE_W = 1.22;
export const N_LANES = 8;
export const laneZ = (i) => -(i + 0.5) * LANE_W;
export const RUNWAY_Z = laneZ(3.5);

function canvasTex(w, h, draw, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 4;
  return t;
}

function rnd(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

function crowdTexture(frame) {
  return canvasTex(1024, 512, (g, w, h) => {
    const r = rnd(1234);
    g.fillStyle = '#5b6170'; g.fillRect(0, 0, w, h);
    const rows = 14, rh = h / rows;
    const shirts = ['#e63946', '#f1c40f', '#2a9d8f', '#ffffff', '#3a86ff', '#ff7f11', '#8338ec', '#06d6a0', '#ef476f', '#222', '#9fb4c7', '#e9c46a'];
    const skins = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#f5d0b0'];
    for (let row = 0; row < rows; row++) {
      const y = row * rh;
      g.fillStyle = row % 2 ? '#4a4f5c' : '#555b69';
      g.fillRect(0, y + rh * 0.78, w, rh * 0.22);
      for (let x = 4; x < w; x += 13 + r() * 6) {
        if (r() < 0.07) continue; // asiento vacío
        const up = frame && r() < 0.35 ? -rh * 0.18 : 0;
        const sh = shirts[Math.floor(r() * shirts.length)];
        const sk = skins[Math.floor(r() * skins.length)];
        g.fillStyle = sh;
        g.fillRect(x, y + rh * 0.42 + up, 10, rh * 0.42);
        g.fillStyle = sk;
        g.beginPath(); g.arc(x + 5, y + rh * 0.3 + up, rh * 0.17, 0, Math.PI * 2); g.fill();
        if (frame && up && r() < 0.6) { g.fillRect(x - 2, y + rh * 0.05 + up, 3, rh * 0.35); g.fillRect(x + 9, y + rh * 0.05 + up, 3, rh * 0.35); }
        if (r() < 0.3) { g.fillStyle = ['#222', '#6b4423', '#d4a017', '#999'][Math.floor(r() * 4)]; g.fillRect(x + 1, y + rh * 0.13 + up, 8, rh * 0.1); }
      }
    }
  }, 6, 1);
}

export class Stadium {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.courseGroup = new THREE.Group();
    scene.add(this.courseGroup);
    this.crowdTex = [crowdTexture(0), crowdTexture(1)];
    this.excite = 0; this.crowdT = 0;
    this.build();
  }

  build() {
    const g = this.group;
    // césped
    const grassTex = canvasTex(256, 256, (c, w, h) => {
      for (let i = 0; i < 16; i++) { c.fillStyle = i % 2 ? '#4f9a2f' : '#5aab36'; c.fillRect(i * 16, 0, 16, h); }
      const r = rnd(7);
      for (let i = 0; i < 3000; i++) { c.fillStyle = `rgba(0,${60 + r() * 80},0,0.15)`; c.fillRect(r() * w, r() * h, 2, 2); }
    }, 60, 10);
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(400, 80), new THREE.MeshLambertMaterial({ map: grassTex }));
    grass.rotation.x = -Math.PI / 2; grass.position.set(60, -0.01, -10); grass.receiveShadow = true;
    g.add(grass);

    // pista de tartán
    const trackTex = canvasTex(256, 256, (c, w, h) => {
      c.fillStyle = '#c2462a'; c.fillRect(0, 0, w, h);
      const r = rnd(3);
      for (let i = 0; i < 6000; i++) { const v = r(); c.fillStyle = v > 0.5 ? 'rgba(255,140,100,0.18)' : 'rgba(90,20,10,0.18)'; c.fillRect(r() * w, r() * h, 2, 2); }
    }, 80, 4);
    const tw = N_LANES * LANE_W + 1.2;
    const track = new THREE.Mesh(new THREE.PlaneGeometry(260, tw), new THREE.MeshLambertMaterial({ map: trackTex }));
    track.rotation.x = -Math.PI / 2; track.position.set(55, 0, -tw / 2 + 0.6); track.receiveShadow = true;
    g.add(track);
    // líneas de calle
    const white = new THREE.MeshBasicMaterial({ color: 0xf4f4f4 });
    for (let i = 0; i <= N_LANES; i++) {
      const l = new THREE.Mesh(new THREE.PlaneGeometry(260, 0.05), white);
      l.rotation.x = -Math.PI / 2; l.position.set(55, 0.003, -i * LANE_W);
      g.add(l);
    }
    // muro / vallas publicitarias del fondo
    const adTex = canvasTex(1024, 64, (c, w, h) => {
      const blocks = ['ZANCADA LOCA', 'ATLETISMO', 'ZANCADA LOCA', 'RÉCORD!'];
      const bw = w / blocks.length;
      blocks.forEach((t, i) => {
        c.fillStyle = i % 2 ? '#123a8a' : '#f2f2f2'; c.fillRect(i * bw, 0, bw, h);
        c.fillStyle = i % 2 ? '#ffd23f' : '#123a8a';
        c.font = 'bold 38px Arial Black, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(t, i * bw + bw / 2, h / 2 + 2);
      });
    }, 20, 1);
    const ads = new THREE.Mesh(new THREE.PlaneGeometry(400, 0.9), new THREE.MeshBasicMaterial({ map: adTex }));
    ads.position.set(60, 0.45, -N_LANES * LANE_W - 3.2);
    g.add(ads);
    this.adTex = adTex;
    // gradas
    const standMat = new THREE.MeshBasicMaterial({ map: this.crowdTex[0] });
    this.standMat = standMat;
    for (let k = 0; k < 2; k++) {
      const stand = new THREE.Mesh(new THREE.PlaneGeometry(400, 14), standMat);
      stand.position.set(60, 0.9 + 4.6 + k * 9, -N_LANES * LANE_W - 9 - k * 11);
      stand.rotation.x = -0.5;
      g.add(stand);
    }
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(400, 1.3), new THREE.MeshLambertMaterial({ color: 0x2b2f3a }));
    wall.position.set(60, 1.4, -N_LANES * LANE_W - 3.3);
    g.add(wall);
    // cielo
    const skyTex = canvasTex(512, 256, (c, w, h) => {
      const gr = c.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#3d8fe0'); gr.addColorStop(1, '#bfe3ff');
      c.fillStyle = gr; c.fillRect(0, 0, w, h);
      const r = rnd(11);
      for (let i = 0; i < 10; i++) {
        const x = r() * w, y = 30 + r() * 90;
        c.fillStyle = 'rgba(255,255,255,0.85)';
        for (let j = 0; j < 6; j++) { c.beginPath(); c.arc(x + j * 12, y + Math.sin(j) * 6, 14 + r() * 10, 0, Math.PI * 2); c.fill(); }
      }
    }, 3, 1);
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(700, 120), new THREE.MeshBasicMaterial({ map: skyTex, depthWrite: false }));
    sky.position.set(60, 40, -90);
    g.add(sky);
    this.scene.background = new THREE.Color(0x8cc8f5);
    this.scene.fog = new THREE.Fog(0x9fd0f5, 60, 160);

    // fotógrafos simples (cajas) cerca de la meta se añaden por recorrido
    this.boardCanvas = document.createElement('canvas');
    this.boardCanvas.width = 256; this.boardCanvas.height = 96;
    this.boardTex = new THREE.CanvasTexture(this.boardCanvas);
    this.boardTex.colorSpace = THREE.SRGBColorSpace;
    this.setBoardText('ZANCADA', 'LOCA');
  }

  setBoardText(a, b) {
    const c = this.boardCanvas.getContext('2d');
    c.fillStyle = '#111'; c.fillRect(0, 0, 256, 96);
    c.fillStyle = '#ffcc33'; c.font = 'bold 36px Courier New, monospace'; c.textAlign = 'center';
    c.fillText(a, 128, 40); c.fillText(b, 128, 82);
    // efecto LED
    c.fillStyle = 'rgba(0,0,0,0.35)';
    for (let x = 0; x < 256; x += 4) c.fillRect(x, 0, 1, 96);
    for (let y = 0; y < 96; y += 4) c.fillRect(0, y, 256, 1);
    this.boardTex.needsUpdate = true;
  }

  /** Construye los elementos de la prueba. courses: un recorrido por calle (para vallas) */
  setCourse(ev, courses, lanes) {
    const cg = this.courseGroup;
    while (cg.children.length) cg.remove(cg.children[0]);
    this.hurdleMeshes = [];
    const white = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const c0 = courses[0];
    const z0 = -N_LANES * LANE_W;
    const markerTex = (txt) => canvasTex(128, 64, (c, w, h) => {
      c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.strokeStyle = '#222'; c.lineWidth = 4; c.strokeRect(2, 2, w - 4, h - 4);
      c.fillStyle = '#111'; c.font = 'bold 34px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, w / 2, h / 2 + 2);
    });
    const addMarker = (x, txt, z = z0 - 0.6, y = 0.5) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.45), new THREE.MeshBasicMaterial({ map: markerTex(txt) }));
      m.position.set(x, y, z); cg.add(m);
    };
    if (ev.type === 'race') {
      const line = (x, wdt = 0.08) => {
        const l = new THREE.Mesh(new THREE.PlaneGeometry(wdt, N_LANES * LANE_W), lineMat);
        l.rotation.x = -Math.PI / 2; l.position.set(x, 0.004, z0 / 2); cg.add(l);
      };
      line(0); line(c0.finishX, 0.12);
      for (let d = 10; d < c0.finishX; d += 10) addMarker(d, `${d}m`);
      if (c0.finishX <= 30) for (let d = 5; d < c0.finishX; d += 10) addMarker(d, `${d}m`);
      addMarker(c0.finishX, 'META', z0 - 0.6, 0.9);
      // números de calle
      for (let i = 0; i < N_LANES; i++) {
        const t = canvasTex(64, 64, (c, w, h) => { c.fillStyle = '#fff'; c.font = 'bold 50px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(i + 1), w / 2, h / 2); });
        const m = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.6), new THREE.MeshBasicMaterial({ map: t, transparent: true }));
        m.rotation.x = -Math.PI / 2; m.position.set(-1.2, 0.005, laneZ(i)); cg.add(m);
      }
      // tacos de salida
      const blockMat = new THREE.MeshLambertMaterial({ color: 0x444444 });
      for (const ln of lanes) {
        for (const dx of [-0.55, -0.95]) {
          const b = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.12), blockMat);
          b.position.set(dx - 0.05, 0.05, laneZ(ln) + (dx < -0.7 ? -0.12 : 0.12)); cg.add(b);
        }
      }
      // vallas
      courses.forEach((c, k) => {
        if (!c.hurdles) return;
        const z = laneZ(lanes[k]);
        c.hurdles.forEach(h => {
          const m = c.kind === 'steeple' ? makeBarrier(h.h) : makeHurdle(h.h);
          m.position.set(h.x, 0, z);
          cg.add(m);
          this.hurdleMeshes.push({ mesh: m, h, ang: 0 });
        });
        if (c.water) {
          const wm = new THREE.Mesh(new THREE.PlaneGeometry(c.water[1] - c.water[0], LANE_W * 0.98),
            new THREE.MeshPhongMaterial({ color: 0x2f8fd8, shininess: 90, transparent: true, opacity: 0.85 }));
          wm.rotation.x = -Math.PI / 2; wm.position.set((c.water[0] + c.water[1]) / 2, 0.006, z); cg.add(wm);
        }
      });
      // marcador LED en la meta
      const board = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.0, 0.15), [0, 0, 0, 0, new THREE.MeshBasicMaterial({ map: this.boardTex }), 0].map(m => m || new THREE.MeshLambertMaterial({ color: 0xc9a227 })));
      board.position.set(c0.finishX + 4, 2.4, z0 - 1.6); cg.add(board);
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2, 0.12), new THREE.MeshLambertMaterial({ color: 0x777777 }));
      pole.position.set(c0.finishX + 4, 1, z0 - 1.6); cg.add(pole);
      // cámaras de fotógrafos
      for (let i = 0; i < 3; i++) addPhotographer(cg, c0.finishX + 2 + i * 1.3, z0 - 1.1);
    } else {
      // salto: pasillo, tabla y foso
      const z = RUNWAY_Z;
      const runway = new THREE.Mesh(new THREE.PlaneGeometry(c0.sandStart + 2, 1.3), new THREE.MeshLambertMaterial({ color: 0xb53d24 }));
      runway.rotation.x = -Math.PI / 2; runway.position.set((c0.sandStart - 2) / 2, 0.004, z); cg.add(runway);
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.012, 1.22), white);
      board.position.set(c0.boardX - 0.1, 0.006, z); cg.add(board);
      const plast = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.014, 1.22), new THREE.MeshLambertMaterial({ color: 0x2f9e44 }));
      plast.position.set(c0.boardX + 0.05, 0.007, z); cg.add(plast);
      const sandTex = canvasTex(256, 128, (c, w, h) => {
        c.fillStyle = '#e3c58f'; c.fillRect(0, 0, w, h);
        const r = rnd(5);
        for (let i = 0; i < 4000; i++) { c.fillStyle = r() > 0.5 ? 'rgba(255,240,200,0.4)' : 'rgba(150,110,60,0.25)'; c.fillRect(r() * w, r() * h, 2, 2); }
      }, 4, 1);
      const sand = new THREE.Mesh(new THREE.BoxGeometry(c0.sandEnd - c0.sandStart, 0.04, 3), new THREE.MeshLambertMaterial({ map: sandTex }));
      sand.position.set((c0.sandStart + c0.sandEnd) / 2, -0.015, z); sand.receiveShadow = true; cg.add(sand);
      this.sandMesh = sand;
      // regla de distancias junto al foso
      const ruler = new THREE.Mesh(new THREE.PlaneGeometry(c0.sandEnd - c0.boardX, 0.35), new THREE.MeshBasicMaterial({
        map: canvasTex(2048, 64, (c, w, h) => {
          c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
          const len = c0.sandEnd - c0.boardX;
          c.fillStyle = '#111'; c.font = 'bold 36px Arial'; c.textAlign = 'center';
          for (let m = 0; m <= len; m += 0.5) {
            const x = m / len * w;
            c.fillRect(x - 1, 0, 3, m % 1 === 0 ? 30 : 16);
            if (m % 1 === 0 && m > 0) c.fillText(String(m), x, 60);
          }
        }),
      }));
      ruler.position.set((c0.boardX + c0.sandEnd) / 2, 0.2, z - 1.9); cg.add(ruler);
      for (let d = 10; d < c0.boardX; d += 10) addMarker(d, `${c0.boardX - d}m`, z - 1.2, 0.3);
      addPhotographer(cg, c0.sandStart + 2, z - 3);
      addPhotographer(cg, c0.sandStart + 4, z - 3.2);
      this.flag = makeFlag();
      this.flag.position.set(c0.boardX - 0.3, 0, z - 1.0);
      this.flag.visible = false;
      cg.add(this.flag);
      this.markMesh = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 1.4), new THREE.MeshBasicMaterial({ color: 0xff2222 }));
      this.markMesh.visible = false; cg.add(this.markMesh);
    }
  }

  showFlag(valid) {
    if (!this.flag) return;
    this.flag.visible = true;
    this.flag.userData.cloth.material.color.set(valid ? 0xffffff : 0xff2020);
  }
  hideFlag() { if (this.flag) this.flag.visible = false; if (this.markMesh) this.markMesh.visible = false; }
  showMark(x) { if (this.markMesh) { this.markMesh.visible = true; this.markMesh.position.set(x, 0.02, RUNWAY_Z); } }

  update(dt) {
    // vallas derribadas
    if (this.hurdleMeshes) for (const hm of this.hurdleMeshes) {
      const target = hm.h.down ? -Math.PI / 2 * 0.95 : 0;
      if (hm.ang !== target) {
        hm.ang += (target - hm.ang) * Math.min(1, dt * 14);
        if (Math.abs(target - hm.ang) < 0.001) hm.ang = target;
        hm.mesh.rotation.z = hm.ang;
      }
    }
    // público animado
    this.crowdT += dt * (1 + this.excite * 6);
    const f = Math.floor(this.crowdT * 2) % 2;
    const tex = this.crowdTex[this.excite > 0.2 ? f : 0];
    if (this.standMat.map !== tex) { this.standMat.map = tex; this.standMat.needsUpdate = true; }
    this.excite = Math.max(0, this.excite - dt * 0.3);
    this.adTex.offset.x += dt * 0.01;
  }
}

function makeHurdle(h) {
  const g = new THREE.Group();
  const white = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const dark = new THREE.MeshLambertMaterial({ color: 0x222222 });
  const barTex = canvasTex(128, 16, (c, w, hh) => { for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#111' : '#fff'; c.fillRect(i * 16, 0, 16, hh); } });
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 1.0), new THREE.MeshLambertMaterial({ map: barTex }));
  bar.position.set(0, h - 0.04, 0); bar.castShadow = true;
  g.add(bar);
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.03, h, 0.03), white);
    post.position.set(0, h / 2, s * 0.48); g.add(post);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.03, 0.04), dark);
    foot.position.set(-0.3, 0.015, s * 0.48); g.add(foot);
  }
  return g;
}
function makeBarrier(h) {
  const g = new THREE.Group();
  const beamTex = canvasTex(128, 16, (c, w, hh) => { for (let i = 0; i < 4; i++) { c.fillStyle = i % 2 ? '#111' : '#fff'; c.fillRect(i * 32, 0, 32, hh); } });
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 1.2), new THREE.MeshLambertMaterial({ map: beamTex }));
  beam.position.set(0, h - 0.065, 0); beam.castShadow = true; g.add(beam);
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, h, 0.1), new THREE.MeshLambertMaterial({ color: 0xdddddd }));
    post.position.set(0, h / 2, s * 0.5); g.add(post);
  }
  return g;
}
function makeFlag() {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.4), new THREE.MeshLambertMaterial({ color: 0x333333 }));
  pole.position.y = 0.7; g.add(pole);
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.35), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
  cloth.position.set(0.25, 1.2, 0); g.add(cloth);
  g.userData.cloth = cloth;
  return g;
}
function addPhotographer(g, x, z) {
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.6, 0.3), new THREE.MeshLambertMaterial({ color: [0x333355, 0x553333, 0x335533][Math.floor(Math.abs(x * 7)) % 3] }));
  body.position.set(x, 0.3, z); g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), new THREE.MeshLambertMaterial({ color: 0xe0ac69 }));
  head.position.set(x, 0.72, z); g.add(head);
  const cam = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.15, 0.15), new THREE.MeshLambertMaterial({ color: 0x111111 }));
  cam.position.set(x - 0.05, 0.72, z + 0.18); g.add(cam);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.25), new THREE.MeshLambertMaterial({ color: 0x222222 }));
  lens.rotation.x = Math.PI / 2; lens.position.set(x - 0.05, 0.72, z + 0.35); g.add(lens);
}
