// GPU particles: one instanced quad per particle, motion evaluated analytically from the
// spawn state (zero CPU work per particle after spawn). Layout written by ParticleSystem.ts.
attribute vec4 a0; // spawn position xyz, birth time
attribute vec4 a1; // velocity xyz, life
attribute vec4 a2; // start colour rgb (× intensity), fade exponent
attribute vec4 a3; // end colour rgb, white-hot amount
attribute vec4 a4; // size start, size end, rotation, rotation speed
attribute vec4 a5; // gravity, drag, turbulence amplitude, turbulence frequency
attribute vec4 a6; // attractor xyz, attraction 0…1
attribute vec4 a7; // orbit rad/s, first atlas cell, flipbook frames, ramp row (-1 none)
attribute vec4 a8; // velocity stretch, orientation (0 billboard, 1 velocity, 2 ground), additive 0…1, seed

uniform float uTime;
uniform vec2 uAtlasGrid;
uniform float uCameraBias;

varying vec2 vUv;
varying vec4 vColor;   // rgb, alpha over life
varying vec4 vParams;  // hot, ramp row, additive, life t

void main() {
  float age = uTime - a0.w;
  float life = max(a1.w, 0.0001);
  float t = age / life;
  if (age < 0.0 || t >= 1.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vUv = vec2(0.0);
    vColor = vec4(0.0);
    vParams = vec4(0.0);
    return;
  }

  // Ballistic motion with linear drag (closed form).
  vec3 g = vec3(0.0, -a5.x, 0.0);
  float k = a5.y;
  vec3 p;
  vec3 vel;
  if (k > 0.001) {
    float e = exp(-k * age);
    p = a0.xyz + a1.xyz * (1.0 - e) / k + g * (age / k - (1.0 - e) / (k * k));
    vel = a1.xyz * e + g * (1.0 - e) / k;
  } else {
    p = a0.xyz + a1.xyz * age + 0.5 * g * age * age;
    vel = a1.xyz + g * age;
  }

  // Orbit around the vertical axis through the attractor (spirals, vortices).
  if (a7.x != 0.0) {
    float ang = a7.x * age;
    vec2 d = p.xz - a6.xz;
    float c = cos(ang);
    float s = sin(ang);
    p.xz = a6.xz + vec2(c * d.x - s * d.y, s * d.x + c * d.y);
  }

  // Cheap curl-ish wobble.
  if (a5.z > 0.0) {
    float f = a5.w;
    float sd = a8.w * VFX_TAU;
    vec3 w = vec3(sin(age * f + sd + p.y * 1.7), sin(age * f * 1.31 + sd * 2.0), cos(age * f * 0.87 + sd * 3.0 + p.x * 1.7));
    p += w * a5.z * smoothstep(0.0, 0.25, t);
  }

  // Pull toward the attractor (implosions, drains, homing motes).
  p = mix(p, a6.xyz, a6.w * t * t);

  float size = mix(a4.x, a4.y, 1.0 - (1.0 - t) * (1.0 - t));
  size *= 0.45 + 0.55 * smoothstep(0.0, 0.07, t);
  float rot = a4.z + a4.w * age;
  float orient = a8.y;

  vec4 mvPos;
  if (orient > 1.5) {
    float c = cos(rot);
    float s = sin(rot);
    vec2 q = vec2(c * position.x - s * position.y, s * position.x + c * position.y) * size;
    mvPos = viewMatrix * vec4(p + vec3(q.x, 0.0, -q.y), 1.0);
  } else {
    mvPos = viewMatrix * vec4(p, 1.0);
    vec2 q;
    if (orient > 0.5) {
      vec2 dir = (viewMatrix * vec4(vel, 0.0)).xy;
      float sp = length(dir);
      dir = sp > 1e-4 ? dir / sp : vec2(1.0, 0.0);
      vec2 nrm = vec2(-dir.y, dir.x);
      float stretch = 1.0 + a8.x * length(vel);
      q = dir * position.x * size * stretch + nrm * position.y * size;
    } else {
      float c = cos(rot);
      float s = sin(rot);
      q = vec2(c * position.x - s * position.y, s * position.x + c * position.y) * size;
    }
    mvPos.xy += q;
    // Nudge toward the camera so sprites around a token never clip into it.
    mvPos.xyz += normalize(-mvPos.xyz) * uCameraBias;
  }
  gl_Position = projectionMatrix * mvPos;

  float cell = a7.y;
  if (a7.z > 0.5) cell += min(floor(t * a7.z), a7.z - 1.0);
  float col = mod(cell, uAtlasGrid.x);
  float row = floor(cell / uAtlasGrid.x);
  vec2 local = position.xy + 0.5;
  vUv = vec2((col + local.x) / uAtlasGrid.x, 1.0 - (row + 1.0 - local.y) / uAtlasGrid.y);

  float fadeIn = smoothstep(0.0, 0.05, t);
  float alpha = fadeIn * (1.0 - pow(t, max(a2.w, 0.2)));
  vColor = vec4(mix(a2.rgb, a3.rgb, t), alpha);
  vParams = vec4(a3.w, a7.w, a8.z, t);
}
