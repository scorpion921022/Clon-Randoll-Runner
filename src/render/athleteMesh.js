// Malla 3D de un atleta construida con cápsulas y orientada a partir de las
// articulaciones 2D de la física.
import * as THREE from 'three';
import { J, THIGH, SHIN, FOOT, TORSO, UPPER_ARM, FOREARM, HEAD_R } from '../physics/constants.js';

const UP = new THREE.Vector3(0, 1, 0);
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpD = new THREE.Vector3();

export const SKINS = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#5c3a21'];
export const HAIRS = ['#1b1b1b', '#5a3a1a', '#d9b25f', '#8b2e16', '#3b2a1a', '#bbbbbb'];

export class AthleteMesh {
  constructor({ jersey = '#e63946', shorts = '#1d3557', skin = SKINS[0], hair = HAIRS[0], shoes = '#ffffff', number = 1 }) {
    this.group = new THREE.Group();
    const m = (c) => new THREE.MeshLambertMaterial({ color: c });
    const skinM = m(skin), skinFar = m(new THREE.Color(skin).multiplyScalar(0.78));
    const jerseyM = m(jersey), shortsM = m(shorts), shortsFar = m(new THREE.Color(shorts).multiplyScalar(0.75));
    const shoeM = m(shoes), shoeFar = m(new THREE.Color(shoes).multiplyScalar(0.7));
    this.bones = [];
    const cap = (r, len, mat, a, b, z, scaleZ = 1) => {
      const geo = new THREE.CapsuleGeometry(r, Math.max(0.001, len), 4, 10);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.scale.z = scaleZ;
      this.group.add(mesh);
      this.bones.push({ mesh, a, b, z, len });
      return mesh;
    };
    // z: + hacia la cámara (lado derecho), - lado izquierdo (más lejos)
    const L = -0.11, R = 0.11;
    // piernas lejanas primero
    cap(0.075, THIGH - 0.05, skinFar, J.HIP, J.KNEE_L, L);
    cap(0.057, SHIN - 0.04, skinFar, J.KNEE_L, J.ANKLE_L, L);
    cap(0.045, FOOT - 0.04, shoeFar, J.ANKLE_L, J.TOE_L, L);
    cap(0.088, THIGH * 0.35, shortsFar, J.HIP, J.KNEE_L, L).userData.partial = 0.38;
    cap(0.042, UPPER_ARM - 0.04, skinFar, J.NECK, J.ELBOW_L, L * 1.7);
    cap(0.038, FOREARM - 0.03, skinFar, J.ELBOW_L, J.HAND_L, L * 1.7);
    // torso
    const torso = cap(0.15, TORSO - 0.22, jerseyM, J.HIP, J.NECK, 0, 0.75);
    torso.userData.offset = 0.03;
    cap(0.16, 0.06, shortsM, J.HIP, J.NECK, 0, 0.78).userData.partial = 0.12;
    // número en la camiseta
    const numTex = numberTexture(number, jersey);
    const bib = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.15), new THREE.MeshBasicMaterial({ map: numTex, transparent: true }));
    this.group.add(bib);
    this.bib = bib;
    // cabeza
    const head = new THREE.Mesh(new THREE.SphereGeometry(HEAD_R, 16, 12), skinM);
    head.castShadow = true;
    this.group.add(head);
    const hairM = new THREE.Mesh(new THREE.SphereGeometry(HEAD_R * 1.04, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), m(hair));
    head.add(hairM); hairM.rotation.z = 0.5;
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), skinM);
    nose.position.set(HEAD_R * 0.98, -0.01, 0); head.add(nose);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 6), m('#111'));
    eye.position.set(HEAD_R * 0.8, 0.025, 0.055); head.add(eye);
    const eye2 = eye.clone(); eye2.position.z = -0.055; head.add(eye2);
    this.head = head;
    // pierna y brazo cercanos
    cap(0.075, THIGH - 0.05, skinM, J.HIP, J.KNEE_R, R);
    cap(0.057, SHIN - 0.04, skinM, J.KNEE_R, J.ANKLE_R, R);
    cap(0.045, FOOT - 0.04, shoeM, J.ANKLE_R, J.TOE_R, R);
    cap(0.088, THIGH * 0.35, shortsM, J.HIP, J.KNEE_R, R).userData.partial = 0.38;
    cap(0.042, UPPER_ARM - 0.04, skinM, J.NECK, J.ELBOW_R, R * 1.7);
    cap(0.038, FOREARM - 0.03, skinM, J.ELBOW_R, J.HAND_R, R * 1.7);
    // sombra blob barata para cuando no hay sombras
    const blob = new THREE.Mesh(new THREE.CircleGeometry(0.35, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2;
    this.blob = blob;
    this.group.add(blob);
    this.z = 0;
    this.alpha = 1;
  }

  setOpacity(a) {
    if (a === this.alpha) return;
    this.alpha = a;
    this.group.traverse(o => {
      if (o.material && o !== this.blob) { o.material.transparent = a < 1; o.material.opacity = a; o.material.depthWrite = a >= 1; }
    });
  }

  /** joints: array plano [x0,y0,x1,y1...] o array de {x,y} */
  update(joints, z) {
    const get = Array.isArray(joints) && typeof joints[0] === 'number'
      ? (i, v) => v.set(joints[i * 2], joints[i * 2 + 1], 0)
      : (i, v) => v.set(joints[i].x, joints[i].y, 0);
    for (const b of this.bones) {
      get(b.a, tmpA); get(b.b, tmpB);
      tmpA.z = tmpB.z = z + b.z;
      tmpD.subVectors(tmpB, tmpA);
      const len = tmpD.length() || 1e-4;
      tmpD.divideScalar(len);
      const partial = b.mesh.userData.partial;
      if (partial) {
        tmpB.copy(tmpA).addScaledVector(tmpD, len * partial);
        b.mesh.position.addVectors(tmpA, tmpB).multiplyScalar(0.5);
      } else {
        b.mesh.position.addVectors(tmpA, tmpB).multiplyScalar(0.5);
      }
      b.mesh.quaternion.setFromUnitVectors(UP, tmpD);
    }
    get(J.HEAD, tmpA);
    get(J.NECK, tmpB);
    this.head.position.set(tmpA.x, tmpA.y, z);
    this.head.rotation.z = Math.atan2(tmpA.x - tmpB.x, tmpA.y - tmpB.y) * -1 + 0.0;
    // dorsal: en el pecho, hacia la cámara
    get(J.CHEST, tmpA);
    get(J.NECK, tmpB);
    this.bib.position.set(tmpA.x * 0.6 + tmpB.x * 0.4, tmpA.y * 0.6 + tmpB.y * 0.4, z + 0.115);
    this.bib.rotation.z = -Math.atan2(tmpB.x - tmpA.x, tmpB.y - tmpA.y);
    get(J.HIP, tmpA);
    this.blob.position.set(tmpA.x, 0.012, z);
    const s = Math.max(0.3, 1.2 - tmpA.y * 0.6);
    this.blob.scale.set(s, s * 0.6, 1);
  }
}

function numberTexture(n, jersey) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 56;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(2, 2, 60, 52);
  g.fillStyle = '#111'; g.font = 'bold 38px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(n), 32, 30);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
