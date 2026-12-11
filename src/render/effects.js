// Efectos "wow": confeti, fuegos artificiales y flashes de fotógrafos.
import * as THREE from 'three';

const COLORS = [0xff3b3b, 0xffd23f, 0x3bceac, 0x3a86ff, 0xff7bd5, 0xffffff, 0xff9f1c, 0x8338ec];

export class Effects {
  constructor(scene) {
    this.scene = scene;
    // confeti instanciado
    const N = 700;
    this.N = N;
    const geo = new THREE.PlaneGeometry(0.06, 0.035);
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    this.confetti = new THREE.InstancedMesh(geo, mat, N);
    this.confetti.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.confetti.frustumCulled = false;
    const c = new THREE.Color();
    this.cp = [];
    for (let i = 0; i < N; i++) {
      c.setHex(COLORS[i % COLORS.length]);
      this.confetti.setColorAt(i, c);
      this.cp.push({ p: new THREE.Vector3(0, -50, 0), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), life: 0 });
    }
    scene.add(this.confetti);
    this.dummy = new THREE.Object3D();

    // fuegos artificiales: puntos
    const FN = 1500;
    this.fw = { n: FN, pos: new Float32Array(FN * 3), col: new Float32Array(FN * 3), vel: new Float32Array(FN * 3), life: new Float32Array(FN), next: 0 };
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(this.fw.pos, 3).setUsage(THREE.DynamicDrawUsage));
    fg.setAttribute('color', new THREE.BufferAttribute(this.fw.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.fwPoints = new THREE.Points(fg, new THREE.PointsMaterial({ size: 0.35, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.fwPoints.frustumCulled = false;
    scene.add(this.fwPoints);
    for (let i = 0; i < FN; i++) this.fw.pos[i * 3 + 1] = -100;

    // flashes en la grada
    const SN = 60;
    this.flashPos = new Float32Array(SN * 3);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.flashPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.flashes = new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.6, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.flashes.frustumCulled = false;
    scene.add(this.flashes);
    this.flashRate = 0;
    this.focusX = 0;
    this.fwRate = 0;
  }

  confettiBurst(x, y, z, n = 400) {
    let k = 0;
    for (const q of this.cp) {
      if (q.life > 0) continue;
      q.p.set(x + (Math.random() - 0.5) * 8, y + Math.random() * 3, z + (Math.random() - 0.5) * 4);
      q.v.set((Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2);
      q.w.set(Math.random() * 10, Math.random() * 10, Math.random() * 10);
      q.life = 4 + Math.random() * 3;
      if (++k >= n) break;
    }
  }

  firework(x, y, z) {
    const f = this.fw;
    const col = new THREE.Color(COLORS[Math.floor(Math.random() * COLORS.length)]);
    const n = 120;
    for (let k = 0; k < n; k++) {
      const i = f.next; f.next = (f.next + 1) % f.n;
      const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
      const s = 6 + Math.random() * 3;
      f.pos[i * 3] = x; f.pos[i * 3 + 1] = y; f.pos[i * 3 + 2] = z;
      f.vel[i * 3] = Math.sin(ph) * Math.cos(th) * s; f.vel[i * 3 + 1] = Math.cos(ph) * s; f.vel[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * s;
      f.col[i * 3] = col.r; f.col[i * 3 + 1] = col.g; f.col[i * 3 + 2] = col.b;
      f.life[i] = 1.4 + Math.random() * 0.6;
    }
  }

  celebrate(x, seconds = 6) {
    this.celebrateT = seconds;
    this.focusX = x;
    this.flashRate = 1;
    this.fwRate = 1;
  }

  update(dt, focusX) {
    if (focusX !== undefined) this.focusX = focusX;
    const d = this.dummy;
    for (let i = 0; i < this.N; i++) {
      const q = this.cp[i];
      if (q.life > 0) {
        q.life -= dt;
        q.v.y -= 1.2 * dt; q.v.multiplyScalar(1 - 1.8 * dt);
        q.v.y = Math.max(q.v.y, -1.1);
        q.p.addScaledVector(q.v, dt);
        q.p.x += Math.sin(q.life * 3 + i) * dt * 0.6;
        q.r.x += q.w.x * dt; q.r.y += q.w.y * dt; q.r.z += q.w.z * dt;
        if (q.p.y < 0.01) { q.p.y = 0.01; q.v.set(0, 0, 0); q.w.set(0, 0, 0); }
        d.position.copy(q.p); d.rotation.copy(q.r); d.scale.setScalar(1);
      } else { d.position.set(0, -50, 0); d.scale.setScalar(0); }
      d.updateMatrix();
      this.confetti.setMatrixAt(i, d.matrix);
    }
    this.confetti.instanceMatrix.needsUpdate = true;

    const f = this.fw;
    for (let i = 0; i < f.n; i++) {
      if (f.life[i] <= 0) continue;
      f.life[i] -= dt;
      f.vel[i * 3 + 1] -= 4 * dt;
      for (let k = 0; k < 3; k++) { f.vel[i * 3 + k] *= 1 - 1.2 * dt; f.pos[i * 3 + k] += f.vel[i * 3 + k] * dt; }
      const a = Math.max(0, f.life[i] / 1.6);
      f.col[i * 3] *= 0.995; f.col[i * 3 + 1] *= 0.995; f.col[i * 3 + 2] *= 0.995;
      if (f.life[i] <= 0) f.pos[i * 3 + 1] = -100;
      void a;
    }
    this.fwPoints.geometry.attributes.position.needsUpdate = true;
    this.fwPoints.geometry.attributes.color.needsUpdate = true;

    if (this.celebrateT > 0) {
      this.celebrateT -= dt;
      if (Math.random() < dt * 3.5) this.firework(this.focusX + (Math.random() - 0.5) * 30, 14 + Math.random() * 8, -22 - Math.random() * 10);
      if (this.celebrateT <= 0) { this.flashRate = 0.08; this.fwRate = 0; }
    }
    // flashes de cámaras
    const sp = this.flashPos;
    for (let i = 0; i < sp.length / 3; i++) {
      if (Math.random() < this.flashRate * dt * 6) {
        sp[i * 3] = this.focusX + (Math.random() - 0.5) * 50;
        const row = Math.random();
        sp[i * 3 + 1] = 2 + row * 16; sp[i * 3 + 2] = -14 - row * 20;
      } else if (Math.random() < 0.5) sp[i * 3 + 1] = -100;
    }
    this.flashes.geometry.attributes.position.needsUpdate = true;
  }

  clear() {
    for (const q of this.cp) q.life = 0;
    this.fw.life.fill(0);
    for (let i = 0; i < this.fw.n; i++) this.fw.pos[i * 3 + 1] = -100;
    this.celebrateT = 0; this.flashRate = 0;
  }
}
