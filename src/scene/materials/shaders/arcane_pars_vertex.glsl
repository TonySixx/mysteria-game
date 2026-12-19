// Arcane material: extra vertex outputs (world position, UV0, COLOR_1 emissive mask).
varying vec3 vArcaneWorldPos;
varying vec2 vArcaneUv;
#ifdef ARCANE_EMISSIVE_MASK
attribute vec4 color_1;
varying float vArcaneMask;
#endif
