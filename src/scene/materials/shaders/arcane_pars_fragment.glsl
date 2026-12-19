// Arcane material: uniforms. Stage uniforms (u Key/Fill/Rim/Side/Time) are shared by every
// material (scene/materials/stage.ts); the rest are per material (arcaneMaterial.ts).
varying vec3 vArcaneWorldPos;
varying vec2 vArcaneUv;
#ifdef ARCANE_EMISSIVE_MASK
varying float vArcaneMask;
#endif

uniform float uTime;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
uniform vec3 uFillSky;
uniform vec3 uFillGround;
uniform float uFill;
uniform float uStageRim;
uniform vec3 uRimDirSelf;
uniform vec3 uRimDirOpponent;
uniform vec3 uSideColors[ 2 ];
uniform vec2 uLeyLevel;

uniform vec3 uTintShadow;
uniform vec3 uTintLit;
uniform vec2 uBandEdges;
uniform float uOwner;
uniform float uOwnerRim;
uniform vec3 uRimColor;
uniform float uStageRimMat;
uniform float uShine;
uniform vec3 uSpec;
uniform vec3 uCore;
uniform vec3 uEdge;
uniform float uGlow;
uniform float uPulse;
uniform float uSpeed;
uniform float uDensity;

// Owner colour: 0 = self, 1 = opponent (colour-blind aware, follows the settings live).
vec3 arcaneSideColor( float owner ) {
	return owner < 0.5 ? uSideColors[ 0 ] : uSideColors[ 1 ];
}
