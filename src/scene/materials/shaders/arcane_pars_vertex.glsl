// Arcane material: extra vertex outputs (world position, UV0, COLOR_1 emissive mask).
varying vec3 vArcaneWorldPos;
varying vec2 vArcaneUv;
#ifdef ARCANE_CRYSTAL_CUT
varying vec3 vArcaneObj;
#endif
#ifdef ARCANE_EMISSIVE_MASK
attribute vec4 color_1;
varying float vArcaneMask;
#endif
