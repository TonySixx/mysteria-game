// Pooled effect quad: flat on the table (ground), facing the camera (billboard) or
// stretched along a world direction (bolts, streaks). Placement comes from uniforms.
uniform vec3 uCenter;
uniform vec2 uSize;       // half extents in world units
uniform float uRot;
uniform float uOrient;    // 0 ground, 1 billboard, 2 billboard aligned to uDir, 3 upright (y locked)
uniform vec3 uDir;
uniform float uCameraBias; // depth bias toward the camera along the view ray (world units; < 0 = behind)

varying vec2 vP;          // local coordinates −1…1
varying vec2 vScreenDir;  // screen-space direction of uDir (orb flame licks)
varying vec3 vView;       // view-space position (depth test without clipping, quad.frag)

void main() {
  vP = position.xy * 2.0;
  float c = cos(uRot);
  float s = sin(uRot);
  vec2 q = vec2(c * position.x - s * position.y, s * position.x + c * position.y) * 2.0 * uSize;
  vec3 dirView = (viewMatrix * vec4(uDir, 0.0)).xyz;
  vScreenDir = length(dirView.xy) > 1e-5 ? normalize(dirView.xy) : vec2(1.0, 0.0);
  vec4 mv;
  if (uOrient > 2.5) {
    // Upright cylindrical billboard: stands on uCenter, turns around world Y to face the camera.
    vec3 toCam = cameraPosition - uCenter;
    vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x) + vec3(1e-5, 0.0, 0.0));
    vec3 world = uCenter + right * position.x * 2.0 * uSize.x + vec3(0.0, (position.y + 0.5) * 2.0 * uSize.y, 0.0);
    mv = viewMatrix * vec4(world, 1.0);
  } else if (uOrient < 0.5) {
    mv = viewMatrix * vec4(uCenter + vec3(q.x, 0.0, -q.y), 1.0);
  } else {
    mv = viewMatrix * vec4(uCenter, 1.0);
    if (uOrient > 1.5) {
      vec2 d = vScreenDir;
      vec2 n = vec2(-d.y, d.x);
      mv.xy += d * position.x * 2.0 * uSize.x + n * position.y * 2.0 * uSize.y;
    } else {
      mv.xy += q;
    }
  }
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
