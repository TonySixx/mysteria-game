// Arcane material: uniforms. Stage uniforms (u Key/Fill/Rim/Side/Time) are shared by every
// material (scene/materials/stage.ts); the rest are per material (arcaneMaterial.ts).
varying vec3 vArcaneWorldPos;
varying vec2 vArcaneUv;
#ifdef ARCANE_CRYSTAL_CUT
varying vec3 vArcaneObj;
#endif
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

// Bloom thresholds luminance, so a saturated magenta/blue/ruby glow would never bloom while teal
// does. Glow terms are lifted until their luminance matches their peak channel (×0.8, at most
// ×3); the hue-preserving tone curve keeps the colour, bloom adds the halo.
vec3 arcaneGlow( vec3 c ) {
	float peak = max( c.r, max( c.g, c.b ) );
	float lum = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
	return peak > 0.0 ? c * clamp( peak / max( lum, 1e-4 ) * 0.8, 1.0, 3.0 ) : c;
}
