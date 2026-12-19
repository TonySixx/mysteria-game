// Arcane material: stylised lighting. Replaces three's light accumulation in MeshToonMaterial.
// Inputs from the toon shader: diffuseColor (palette colour × map × vertex colour), normal
// (view space, flat when FLAT_SHADED), vViewPosition, totalEmissiveRadiance (× emissiveMap).
// Output convention (ARCHITECTURE §6.7): lit surfaces stay ≤ 1, emissive accents 1.5–4 so only
// they pass the bloom threshold (1.0); everything is clamped at 4.
#ifdef ARCANE_SIDE_TINT
	// *_Self / *_Opponent slots: the colour is the side palette (colour-blind aware), not baked.
	vec3 aSide = arcaneSideColor( uOwner );
#else
	vec3 aSide = vec3( 1.0 );
#endif
vec3 aN = normal;
vec3 aV = normalize( vViewPosition );
vec3 aL = normalize( ( viewMatrix * vec4( uKeyDir, 0.0 ) ).xyz );
vec3 aNw = normalize( ( vec4( aN, 0.0 ) * viewMatrix ).xyz );
float aNdl = dot( aN, aL );
float aAA = max( fwidth( aNdl ) * 0.75, 0.0015 );
float aS1 = smoothstep( uBandEdges.x - aAA, uBandEdges.x + aAA, aNdl );
float aS2 = smoothstep( uBandEdges.y - aAA, uBandEdges.y + aAA, aNdl );
vec3 aTint = mix( mix( uTintShadow, vec3( 1.0 ), aS1 ), uTintLit, aS2 );
float aFacing = clamp( dot( aN, aV ), 0.0, 1.0 );
float aFres = 1.0 - aFacing;
vec3 aAlbedo = diffuseColor.rgb * aSide;
vec3 aCore = uCore * aSide;
vec3 aEdgeCol = uEdge * aSide;
vec3 aFill = mix( uFillGround, uFillSky, aNw.y * 0.5 + 0.5 ) * uFill;

// 3-band toon ramp with hue-shifted shadows (band colours are palette colours, see palette.ts)
vec3 outgoingLight = aAlbedo * ( aTint * uKeyColor + aFill );

#ifdef ARCANE_METAL
	// Painted "matcap" streak: a fixed upper-left highlight on every rounded form, hard edged,
	// plus a small glint from the key light. No environment reflection (style bible §1.2).
	float aMc = dot( aN, normalize( vec3( -0.42, 0.62, 0.66 ) ) );
	float aMcAA = max( fwidth( aMc ) * 0.75, 0.0015 );
	float aStreak = smoothstep( 1.0 - uShine - aMcAA, 1.0 - uShine + aMcAA, aMc );
	vec3 aH = normalize( aL + aV );
	float aGlint = smoothstep( 0.42, 0.58, pow( max( dot( aN, aH ), 0.0 ), 48.0 ) );
	outgoingLight += uSpec * ( aStreak * 0.9 + aGlint * 0.55 );
#endif

#ifdef ARCANE_GEM
	// Faceted gem: flat two-tone ramp + faint core toward the viewer + own-colour fresnel edge +
	// hard white specular dot. Not a bloom source unless `intensity` is raised.
	outgoingLight += aCore * uGlow * pow( aFacing, 2.0 );
	float aGemAA = max( fwidth( aFres ), 0.002 );
	outgoingLight += aEdgeCol * smoothstep( 0.5 - aGemAA, 0.5 + aGemAA, aFres ) * 0.3;
	// Hard white specular dot on the facet that faces the key (painted-gem look).
	vec3 aGH = normalize( aL + aV );
	float aDot = pow( max( dot( aN, aGH ), 0.0 ), 28.0 );
	outgoingLight += vec3( 0.95 ) * smoothstep( 0.62, 0.68, aDot );
#endif

#ifdef ARCANE_CRYSTAL
	// Fake refraction: a gradient sampled along the refracted view ray, so every facet shows a
	// different slice of the "inside"; pale fresnel rim; emissive core that blooms.
	vec3 aR = refract( -aV, aN, 0.72 );
	float aInner = 0.5 + 0.5 * sin( aR.x * 7.0 + aR.y * 5.0 + vArcaneWorldPos.y * 2.5 + uTime * 0.35 * uSpeed );
	vec3 aBody = mix( aCore * 0.32, aAlbedo, aInner );
	aBody *= mix( 0.7, 1.12, 0.5 * ( aS1 + aS2 ) );
	outgoingLight = aBody + aAlbedo * aFill;
	outgoingLight += aEdgeCol * pow( aFres, 2.2 ) * 1.3;
	outgoingLight += arcaneGlow( aCore * uGlow * ( 0.3 + 0.7 * aInner ) * pow( aFacing, 1.4 ) );
#endif

#ifdef ARCANE_LEY
	// Ley-line energy flowing along UV0.u (u = 0 at the source): steady glow + travelling pulses.
	float aU = vArcaneUv.x;
	float aFlow = fract( aU * uDensity - uTime * 0.55 * uSpeed );
	float aDash = smoothstep( 0.0, 0.05, aFlow ) * ( 1.0 - smoothstep( 0.05, 0.3, aFlow ) );
	float aLevel = uOwner < 0.5 ? uLeyLevel.x : uLeyLevel.y;
	vec3 aLeyCol = arcaneSideColor( uOwner );
	float aBreath = 0.88 + 0.12 * sin( uTime * 1.7 * uSpeed + aU * 6.0 );
	outgoingLight = aLeyCol * 0.25 + arcaneGlow( aLeyCol * uGlow * aLevel * ( aBreath + aDash * 1.6 ) );
#endif

#ifdef ARCANE_GLASS
	outgoingLight = aAlbedo * ( 0.3 + 0.45 * aTint ) + aEdgeCol * pow( aFres, 2.0 ) * 1.25;
	diffuseColor.a *= mix( 0.16, 0.92, pow( aFres, 1.6 ) );
#endif

#ifdef ARCANE_HOLO
	// Holographic foil: rainbow bands that shift with view angle and position, plus a sweep.
	float aHue = fract( aFres * 1.3 + dot( vArcaneWorldPos, vec3( 0.21, 0.13, 0.17 ) ) + uTime * 0.06 * uSpeed );
	vec3 aRainbow = 0.5 + 0.5 * cos( 6.28318 * ( aHue + vec3( 0.0, 0.33, 0.67 ) ) );
	float aSweep = smoothstep( 0.6, 1.0, sin( dot( vArcaneWorldPos.xz, vec2( 0.7, 0.4 ) ) * 1.5 - uTime * 1.2 * uSpeed ) );
	outgoingLight = mix( outgoingLight, outgoingLight * 0.55 + aRainbow * 0.6, 0.55 ) + aRainbow * aSweep * 0.6 * uGlow;
#endif

// Emissive (palette colour, or the side colour for *_Self / *_Opponent), masked and pulsing.
vec3 aEmissive = totalEmissiveRadiance * aSide;
float aMask = 1.0;
#ifdef ARCANE_EMISSIVE_MASK
	aMask = vArcaneMask;
#endif
float aWave = 0.5 + 0.5 * sin( uTime * 2.2 * uSpeed + dot( vArcaneWorldPos.xz, vec2( 0.8, 0.55 ) ) );
outgoingLight += arcaneGlow( aEmissive * aMask * ( 1.0 - uPulse * ( 1.0 - aWave ) ) * uGlow );

// Owner rim: crisp toon rim + soft falloff in the owner's colour (tokens, heroes, cards), or a
// fixed rim colour for materials without an owner.
if ( uOwnerRim > 0.0 ) {
	float aRAA = max( fwidth( aFres ), 0.002 );
	float aRim = smoothstep( 0.62 - aRAA, 0.62 + aRAA, aFres ) * 0.7 + pow( aFres, 4.0 ) * 0.5;
	vec3 aRimCol = uOwner > -0.5 ? arcaneSideColor( uOwner ) : uRimColor;
	outgoingLight += aRimCol * aRim * uOwnerRim;
}

// Stage rims: teal light from the player's side, magenta from the opponent's.
float aEdgeLight = pow( aFres, 2.5 ) * uStageRim * uStageRimMat;
outgoingLight += ( uSideColors[ 0 ] * max( dot( aNw, uRimDirSelf ), 0.0 ) + uSideColors[ 1 ] * max( dot( aNw, uRimDirOpponent ), 0.0 ) ) * aEdgeLight;

// Per-effect intensity clamp (style bible risk 6).
outgoingLight = min( outgoingLight, vec3( 4.0 ) );
