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
	// Antique gold: soft key bands, so a bevel reads as a gradient (light where it turns to the
	// key, dark bronze where it turns away) instead of one flat mid band; bevels facing down drop
	// further into bronze. Fill kept low so the gold stays saturated.
	float aMs = 0.16;
	float aM1 = smoothstep( uBandEdges.x - aMs, uBandEdges.x + aMs, aNdl );
	float aM2 = smoothstep( uBandEdges.y - aMs, uBandEdges.y + aMs, aNdl );
	vec3 aMTint = mix( mix( uTintShadow, vec3( 1.0 ), aM1 ), uTintLit, aM2 );
	aMTint *= mix( 0.62, 1.0, smoothstep( -0.4, 0.1, aNw.y ) );
	outgoingLight = aAlbedo * ( aMTint * uKeyColor + aFill * 0.5 );
	// Painted "matcap" streak: a thin bright line where a rounded form turns to the upper left,
	// plus a small glint from the key light. No environment reflection (style bible §1.2).
	float aMc = dot( aN, normalize( vec3( -0.42, 0.62, 0.66 ) ) );
	float aMcAA = max( fwidth( aMc ) * 0.75, 0.0015 );
	float aStreak = smoothstep( 1.0 - uShine - aMcAA, 1.0 - uShine + aMcAA, aMc );
	vec3 aH = normalize( aL + aV );
	float aGlint = smoothstep( 0.42, 0.58, pow( max( dot( aN, aH ), 0.0 ), 48.0 ) );
	outgoingLight += uSpec * ( aStreak * 0.9 + aGlint * 0.55 );
#endif

#ifdef ARCANE_GEM
	// Cut gem (flat-shaded: one shade per facet). A continuous value per facet replaces the toon
	// bands, so neighbouring facets differ like a cut stone. Lit from the screen's upper left (the
	// painted convention; the same on a token lying on the table and a card held upright), facets
	// toward the viewer lighter, walls and facets turned away deep. Low fill: saturated body.
	// Not a bloom source unless `intensity` is raised.
	vec3 aGL = normalize( vec3( -0.45, 0.55, 0.7 ) );
	float aGv = clamp( 0.7 * dot( aN, aGL ) + 0.3 * aFacing, 0.0, 1.0 );
	vec3 aGTint = aGv < 0.52 ? mix( uTintShadow, vec3( 1.0 ), aGv / 0.52 ) : mix( vec3( 1.0 ), uTintLit, ( aGv - 0.52 ) / 0.48 );
	outgoingLight = aAlbedo * ( aGTint * uKeyColor + aFill * 0.3 );
	outgoingLight += aCore * uGlow * pow( aFacing, 2.0 );
	// Glint: the crown facet turned straight to the painted light goes near white. Not view
	// dependent (a mirror test would light the whole table on tokens near the screen edge), so the
	// same facet sparkles on every gem and nothing flickers as pieces move.
	outgoingLight = mix( outgoingLight, vec3( 1.0 ), smoothstep( 0.95, 0.985, dot( aN, aGL ) ) * 0.7 );
#endif

#ifdef ARCANE_CRYSTAL
	// As the reference's spires: flat facets, each with its own shade from the painted upper-left
	// light (deep teal → bright cyan, a near-white glint on the facets that face it), a slow
	// fake-refraction streak inside, a pale fresnel rim, and an emissive core that blooms only
	// where the crystal faces the camera (the halo stays tight instead of fogging the corner).
	vec3 aR = refract( -aV, aN, 0.72 );
	float aInner = 0.5 + 0.5 * sin( aR.x * 7.0 + aR.y * 5.0 + vArcaneWorldPos.y * 2.5 + uTime * 0.35 * uSpeed );
	vec3 aXL = normalize( vec3( -0.45, 0.55, 0.7 ) );
	float aXd = dot( aN, aXL );
	float aXv = clamp( 0.7 * aXd + 0.3 * aFacing, 0.0, 1.0 );
	// Shadow facets go deeper and more saturated (albedo × albedo), lit facets stay the hue.
	vec3 aBody = mix( aAlbedo * ( 0.11 + 0.5 * aAlbedo ), aAlbedo * 0.98, aXv ) * mix( 0.85, 1.1, aInner );
	aBody = mix( aBody, vec3( 1.0 ), smoothstep( 0.86, 0.97, aXd ) * 0.55 );
	float aCrystalGlow = 0.55 * ( 0.25 + 0.75 * aInner ) * pow( aFacing, 2.5 );
	float aCrystalEdge = 0.5;
	#ifdef ARCANE_CRYSTAL_CUT
		// Hexagonal face cut lying in object XZ (end-turn__crystal: pointy along X, apothem 0.433),
		// as the reference: a deep teal middle (the label sits on it) with faint inner streaks,
		// inside a bright bevel band along the outline that carries the glow; facets keep their own
		// shade from the painted upper-left light (as on gems).
		vec3 aCL = normalize( vec3( -0.45, 0.55, 0.7 ) );
		float aCv = clamp( 0.6 * dot( aN, aCL ) + 0.4 * aFacing, 0.0, 1.0 );
		vec2 aHq = abs( vArcaneObj.xz );
		float aHex = max( aHq.y, aHq.x * 0.866 + aHq.y * 0.5 ) / 0.433;
		// Thin band (outer ~14 % of the apothem) as the reference: the teal middle carries the label.
		float aBand = smoothstep( 0.8, 0.9, aHex );
		vec3 aDeep = aAlbedo * mix( 0.24, 0.38, aInner ) * mix( 0.9, 1.1, aCv );
		vec3 aBevel = aAlbedo * mix( 0.7, 1.05, aCv );
		aBody = mix( aDeep, aBevel, aBand );
		aCrystalGlow = aBand * ( 0.45 + 0.55 * aCv ) + ( 1.0 - aBand ) * 0.06 * aInner;
		aCrystalEdge = 0.45;
	#endif
	#ifdef ARCANE_CRYSTAL_MANA
		// Mana bar crystal (camera space, facing the viewer; manaCrystalMaterial): steady facets (no
		// shimmer in the HUD), deep teal → bright cyan from the painted upper-left light, a pale
		// glint facet that stays under the bloom threshold, and a cyan core on the facets facing the
		// camera that passes it a little: the bloom halo is cyan, never white, and the outer facets
		// stay deep, so the cut still reads through the bloom.
		float aMg = smoothstep( 0.9, 0.98, aXd );
		float aMv = clamp( 0.75 * aXd + 0.25 * aFacing, 0.0, 1.0 );
		aBody = mix( aAlbedo * ( 0.08 + 0.45 * aAlbedo ), aAlbedo, aMv );
		aBody = mix( aBody, vec3( 0.7, 0.95, 0.95 ), aMg * 0.6 );
		aCrystalGlow = pow( aFacing, 6.0 ) * ( 1.0 - aMg ) * 0.5;
		aCrystalEdge = 0.35;
	#endif
	outgoingLight = aBody + aAlbedo * aFill;
	outgoingLight += aEdgeCol * pow( aFres, 2.2 ) * aCrystalEdge;
	outgoingLight += arcaneGlow( aCore * uGlow * aCrystalGlow );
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
