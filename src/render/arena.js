// Escena principal: renderer, luces, estadio, atletas, cámaras (con pantalla dividida) y podio.
import * as THREE from 'three';
import { Stadium, laneZ, RUNWAY_Z } from './stadium.js';
import { AthleteMesh } from './athleteMesh.js';
import { Effects } from './effects.js';
import { J } from '../physics/constants.js';

export class Arena {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight(0xdff1ff, 0x4a7a2a, 1.1);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 1.9);
    sun.position.set(8, 18, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -16; sc.right = 16; sc.top = 12; sc.bottom = -12; sc.near = 1; sc.far = 60;
    sun.shadow.bias = -0.0008;
    this.scene.add(sun); this.scene.add(sun.target);
    this.sun = sun;
    this.stadium = new Stadium(this.scene);
    this.effects = new Effects(this.scene);
    this.meshes = [];
    this.views = [{ cam: this.makeCam(), follow: 0, x: 0, zoom: 1 }];
    this.podium = null;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  makeCam() { return new THREE.PerspectiveCamera(36, 1, 0.1, 400); }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.w = w; this.h = h;
  }

  /** Crea mallas de atletas. entries: [{lane, look:{jersey,shorts,skin,hair,number}}] */
  setAthletes(entries) {
    for (const m of this.meshes) this.scene.remove(m.group);
    this.meshes = entries.map(e => {
      const m = new AthleteMesh(e.look);
      m.z = e.z ?? laneZ(e.lane);
      this.scene.add(m.group);
      return m;
    });
  }

  setViews(follows) {
    this.views = follows.map((f, i) => {
      const old = this.views[i];
      return { cam: old ? old.cam : this.makeCam(), follow: f, x: old ? old.x : 0, zoom: 1, label: null };
    });
  }

  snapViews(xs) { this.views.forEach((v, i) => { v.x = xs[i] ?? v.x; }); }

  /**
   * poses: [{joints, visible, alpha}] (índice igual que meshes)
   * focus: x a seguir por vista (array) ; opts.zoom
   */
  render(dt, poses, focus, opts = {}) {
    poses.forEach((p, i) => {
      const m = this.meshes[i];
      if (!m) return;
      m.group.visible = p.visible !== false;
      if (m.group.visible) { m.update(p.joints, m.z); m.setOpacity(p.alpha ?? 1); }
    });
    this.stadium.update(dt);
    const fx = focus[0] ?? 0;
    this.effects.update(dt, fx);
    this.sun.position.set(fx + 8, 18, 12); this.sun.target.position.set(fx, 0, -5);
    const n = this.views.length;
    const r = this.renderer;
    r.setScissorTest(n > 1);
    for (let i = 0; i < n; i++) {
      const v = this.views[i];
      const target = focus[i] ?? fx;
      const k = Math.min(1, dt * 5);
      v.x += (target - v.x) * k;
      const vh = Math.floor(this.h / n);
      const vy = this.h - vh * (i + 1);
      const cam = v.cam;
      cam.aspect = this.w / vh;
      const zoom = opts.zoom ?? 1;
      const laneDepth = opts.z?.[i] ?? (this.meshes[v.follow]?.z ?? laneZ(3));
      const dist = (n > 1 ? 7.5 : 8.5) / zoom;
      cam.fov = n > 2 ? 28 : 34;
      cam.position.set(v.x + 1.2, 1.5 + 0.6 / zoom, laneDepth + dist);
      cam.lookAt(v.x + 1.2, 0.85, laneDepth - 0.5);
      cam.updateProjectionMatrix();
      r.setViewport(0, vy, this.w, vh);
      r.setScissor(0, vy, this.w, vh);
      r.render(this.scene, cam);
    }
    r.setScissorTest(false);
  }

  /** Podio: tres primeros con medallas */
  showPodium(entries) {
    this.hidePodium();
    for (const m of this.meshes) m.group.visible = false;
    const g = new THREE.Group();
    const px = -40;
    g.position.set(px, 0, -4);
    const heights = [1.0, 0.7, 0.45];
    const xs = [0, -1.4, 1.4];
    const cols = [0xf5c518, 0xc0c0c0, 0xcd7f32];
    const mat = new THREE.MeshLambertMaterial({ color: 0xf4f4f4 });
    const numTex = (n) => {
      const c = document.createElement('canvas'); c.width = 128; c.height = 128;
      const x = c.getContext('2d'); x.fillStyle = '#123a8a'; x.font = 'bold 100px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(n), 64, 70);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    };
    for (let i = 0; i < 3; i++) {
      const block = new THREE.Mesh(new THREE.BoxGeometry(1.3, heights[i], 1.2), mat);
      block.position.set(xs[i], heights[i] / 2, 0); block.castShadow = block.receiveShadow = true;
      g.add(block);
      const num = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.6), new THREE.MeshBasicMaterial({ map: numTex(i + 1), transparent: true }));
      num.position.set(xs[i], heights[i] / 2, 0.61); g.add(num);
    }
    this.podiumAthletes = [];
    entries.slice(0, 3).forEach((e, i) => {
      const m = new AthleteMesh(e.look);
      m.group.position.set(xs[i], heights[i], 0);
      m.group.rotation.y = -Math.PI / 2;
      g.add(m.group);
      const medal = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.015, 20), new THREE.MeshStandardMaterial({ color: cols[i], metalness: 0.9, roughness: 0.25 }));
      medal.rotation.x = Math.PI / 2;
      g.add(medal);
      this.podiumAthletes.push({ m, i, medal, x: xs[i], h: heights[i], t: Math.random() * 6 });
    });
    this.scene.add(g);
    this.podium = g;
    this.podiumX = px;
    this.effects.confettiBurst(px, 7, -4, 600);
    this.effects.celebrate(px, 8);
  }
  hidePodium() { if (this.podium) { this.scene.remove(this.podium); this.podium = null; } }

  renderPodium(dt) {
    const t = performance.now() / 1000;
    for (const a of this.podiumAthletes) {
      a.t += dt;
      const joints = podiumPose(a.i, a.t);
      a.m.update(joints, 0);
      // medalla en el pecho
      const c = joints[J.CHEST];
      a.medal.position.set(a.x, a.h + c.y - 0.05, 0.17);
    }
    if (Math.random() < dt * 0.5) this.effects.confettiBurst(this.podiumX, 7, -4, 150);
    this.stadium.update(dt);
    this.effects.update(dt, this.podiumX);
    const cam = this.views[0].cam;
    const r = this.renderer;
    r.setScissorTest(false);
    r.setViewport(0, 0, this.w, this.h);
    cam.aspect = this.w / this.h; cam.fov = 40;
    const sway = Math.sin(t * 0.3) * 0.8;
    const off = this.w > 900 ? 1.6 : 0;
    cam.position.set(this.podiumX + off + sway, 2.3, 3.6);
    cam.lookAt(this.podiumX + off, 1.3, -4);
    cam.updateProjectionMatrix();
    this.sun.position.set(this.podiumX + 6, 16, 10); this.sun.target.position.set(this.podiumX, 0, -4);
    r.render(this.scene, cam);
  }
}

/** Pose de pie para el podio (el primero celebra con los brazos arriba). */
function podiumPose(place, t) {
  const j = [];
  for (let i = 0; i < 14; i++) j.push({ x: 0, y: 0 });
  const bob = place === 0 ? Math.abs(Math.sin(t * 4)) * 0.06 : 0;
  const hipY = 0.92 + bob;
  j[J.HIP] = { x: 0, y: hipY };
  j[J.CHEST] = { x: 0, y: hipY + 0.28 };
  j[J.NECK] = { x: 0, y: hipY + 0.56 };
  j[J.HEAD] = { x: 0.01, y: hipY + 0.72 };
  const kneeY = hipY - 0.46;
  j[J.KNEE_L] = { x: 0.02, y: kneeY }; j[J.KNEE_R] = { x: 0.02, y: kneeY };
  j[J.ANKLE_L] = { x: 0, y: Math.max(0.04, kneeY - 0.46) }; j[J.ANKLE_R] = { x: 0, y: Math.max(0.04, kneeY - 0.46) };
  j[J.TOE_L] = { x: 0.18, y: 0.03 }; j[J.TOE_R] = { x: 0.18, y: 0.03 };
  const n = j[J.NECK];
  if (place === 0) {
    const w = Math.sin(t * 6) * 0.15;
    j[J.ELBOW_L] = { x: n.x + 0.05, y: n.y + 0.28 }; j[J.HAND_L] = { x: n.x + 0.08 + w, y: n.y + 0.55 };
    j[J.ELBOW_R] = { x: n.x + 0.05, y: n.y + 0.28 }; j[J.HAND_R] = { x: n.x + 0.08 - w, y: n.y + 0.55 };
  } else {
    const wave = place === 1 ? Math.sin(t * 5) * 0.2 : 0;
    j[J.ELBOW_L] = { x: n.x, y: n.y - 0.29 }; j[J.HAND_L] = { x: n.x + 0.05, y: n.y - 0.56 };
    j[J.ELBOW_R] = { x: n.x + 0.08, y: n.y + 0.1 }; j[J.HAND_R] = { x: n.x + 0.12 + wave, y: n.y + 0.36 };
  }
  return j;
}

export { laneZ, RUNWAY_Z };
