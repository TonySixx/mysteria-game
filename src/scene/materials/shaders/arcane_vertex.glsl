// Arcane material: runs after <project_vertex> (uses `transformed`).
vec4 arcaneWorld = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
arcaneWorld = batchingMatrix * arcaneWorld;
#endif
#ifdef USE_INSTANCING
arcaneWorld = instanceMatrix * arcaneWorld;
#endif
arcaneWorld = modelMatrix * arcaneWorld;
vArcaneWorldPos = arcaneWorld.xyz;
vArcaneUv = uv;
#ifdef ARCANE_CRYSTAL_CUT
vArcaneObj = transformed;
#endif
#ifdef ARCANE_EMISSIVE_MASK
vArcaneMask = max( color_1.r, max( color_1.g, color_1.b ) );
#endif
