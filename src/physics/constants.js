// Dimensiones del atleta (metros) y constantes físicas compartidas.
export const DT = 1 / 120;          // paso fijo de simulación
export const G = 9.81;

export const THIGH = 0.46;
export const SHIN = 0.46;
export const FOOT = 0.2;
export const TORSO = 0.56;          // cadera -> cuello
export const NECK_HEAD = 0.16;      // cuello -> centro de la cabeza
export const UPPER_ARM = 0.3;
export const FOREARM = 0.28;
export const HEAD_R = 0.11;

export const LEG_REST = 0.9;        // longitud "muelle" de la pierna de apoyo

// Índices de articulaciones (también partículas del ragdoll)
export const J = {
  HEAD: 0, NECK: 1, HIP: 2,
  ELBOW_L: 3, HAND_L: 4, ELBOW_R: 5, HAND_R: 6,
  KNEE_L: 7, ANKLE_L: 8, TOE_L: 9,
  KNEE_R: 10, ANKLE_R: 11, TOE_R: 12,
  CHEST: 13,
};
export const NJ = 14;

export const SURFACE = { TRACK: 0, SAND: 1, WATER: 2 };
