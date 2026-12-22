/**
 * GLSL ES 3.00 shaders (OpenGL ES 3.0 / WebGL 2.0 compatible).
 * Designed to be copied nearly verbatim into Android OpenGL ES 3.0 Kotlin shaders.
 */

export const SOLID_VERTEX_SHADER = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;

uniform mat4 uModel;
uniform mat4 uViewProjection;
uniform mat3 uNormalMatrix;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vLocalPos;
out vec3 vLocalNormal;

void main() {
  vec4 worldPos = uModel * vec4(aPosition, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(uNormalMatrix * aNormal);
  vLocalPos = aPosition;
  vLocalNormal = normalize(aNormal);
  gl_Position = uViewProjection * worldPos;
}
`;

export const SOLID_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vLocalPos;
in vec3 vLocalNormal;

uniform vec3 uBaseColor;
uniform vec3 uCameraPos;
uniform float uRoughness;
uniform float uMetallic;
uniform float uSelected;
uniform vec3 uSelectionTint;
uniform int uTextureType;
uniform float uTextureScale;
uniform float uClipEnabled;
uniform vec3 uClipNormal;
uniform float uClipOffset;

out vec4 fragColor;

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float valueNoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(hash31(i + vec3(0.0, 0.0, 0.0)), hash31(i + vec3(1.0, 0.0, 0.0)), u.x),
      mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), u.x),
      u.y
    ),
    mix(
      mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), u.x),
      mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), u.x),
      u.y
    ),
    u.z
  );
}

vec2 triplanarUv(vec3 p, vec3 n) {
  vec3 an = abs(n);
  if (an.y >= an.x && an.y >= an.z) return p.xz;
  if (an.x >= an.y && an.x >= an.z) return p.zy;
  return p.xy;
}

vec3 applyProceduralTexture(vec3 baseAlbedo, out float roughMod) {
  roughMod = 0.0;
  if (uTextureType == 0) return baseAlbedo;
  float sc = max(uTextureScale, 0.05);
  vec3 p = vLocalPos * sc;
  vec2 uv = triplanarUv(p, vLocalNormal);

  if (uTextureType == 1) {
    // Checkerboard
    vec2 cell = floor(uv * 2.0);
    float chk = mod(cell.x + cell.y, 2.0);
    return mix(baseAlbedo * 0.62, min(baseAlbedo * 1.18 + vec3(0.05), vec3(1.0)), chk);
  }
  if (uTextureType == 2) {
    // Technical tile grid
    vec2 g = abs(fract(uv * 2.0 - 0.5) - 0.5);
    float line = 1.0 - smoothstep(0.025, 0.065, min(g.x, g.y));
    roughMod = line * 0.12;
    return mix(baseAlbedo, baseAlbedo * 0.42, line);
  }
  if (uTextureType == 3) {
    // Stone / Concrete fBm
    float n1 = valueNoise3(p * 3.5);
    float n2 = valueNoise3(p * 9.0) * 0.5;
    float n3 = valueNoise3(p * 20.0) * 0.25;
    float grain = (n1 + n2 + n3) / 1.75;
    roughMod = (grain - 0.5) * 0.25;
    return baseAlbedo * mix(0.68, 1.24, grain);
  }
  if (uTextureType == 4) {
    // Wood grain
    float warp = valueNoise3(p * vec3(1.6, 0.5, 1.6)) * 2.6;
    float rings = sin((length(p.xz) * 10.0 + p.y * 2.0 + warp) * 1.6) * 0.5 + 0.5;
    roughMod = (1.0 - rings) * 0.16;
    return mix(baseAlbedo * 0.56, baseAlbedo * 1.16, rings);
  }
  // 5: Brushed metal
  float streak = valueNoise3(vec3(uv.x * 26.0, uv.y * 2.2, vLocalPos.y * sc * 2.0));
  roughMod = (streak - 0.5) * 0.2;
  return baseAlbedo * mix(0.84, 1.16, streak);
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  if (uClipEnabled > 0.5 && dot(vWorldPos, uClipNormal) - uClipOffset > 0.0) {
    discard;
  }

  vec3 N = normalize(vWorldNormal);
  bool isBack = !gl_FrontFacing;
  if (isBack) {
    N = -N;
  }
  vec3 V = normalize(uCameraPos - vWorldPos);

  // Convert sRGB material color to linear space and apply procedural texture
  vec3 baseAlbedo = pow(max(uBaseColor, vec3(0.0)), vec3(2.2));
  float texRoughMod = 0.0;
  vec3 albedo = applyProceduralTexture(baseAlbedo, texRoughMod);
  float effRoughness = clamp(uRoughness + texRoughMod, 0.05, 1.0);

  // Studio three-point lighting with deliberate warm/cool separation
  vec3 keyDir = normalize(vec3(0.58, 0.72, 0.38));
  vec3 keyColor = vec3(1.0, 0.95, 0.88) * 1.18;

  vec3 fillDir = normalize(vec3(-0.72, 0.28, -0.45));
  vec3 fillColor = vec3(0.48, 0.62, 0.86) * 0.44;

  vec3 rimDir = normalize(vec3(-0.35, 0.48, -0.82));
  vec3 rimColor = vec3(0.76, 0.84, 0.98) * 0.50;

  // Hemisphere ambient (cool studio ceiling, deep graphite floor bounce)
  float hemi = N.y * 0.5 + 0.5;
  vec3 ambient = mix(vec3(0.045, 0.048, 0.058), vec3(0.16, 0.185, 0.225), hemi);

  // Wrapped diffuse keeps shadow sides readable without flattening forms
  float ndlKey = max(dot(N, keyDir), 0.0);
  float ndlFill = max(dot(N, fillDir), 0.0);
  vec3 diffuse = (ndlKey * keyColor + ndlFill * fillColor + ambient) * albedo;

  // Calibrated Blinn-Phong specular scaled by roughness
  float shininess = mix(96.0, 16.0, effRoughness);
  vec3 H = normalize(keyDir + V);
  float specKey = pow(max(dot(N, H), 0.0), shininess) * ndlKey;
  vec3 specTint = mix(vec3(0.24), albedo, uMetallic);
  vec3 specular = specKey * specTint * keyColor * (1.0 - effRoughness * 0.55);

  // Crisp Fresnel rim highlight
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
  vec3 rim = fresnel * max(dot(N, rimDir) * 0.5 + 0.5, 0.0) * rimColor * 0.55;

  vec3 color = diffuse + specular + rim;
  if (isBack && uClipEnabled > 0.5) {
    // Distinct warm graphite-amber tint on interior walls revealed by section cut
    vec3 cutTint = vec3(0.46, 0.24, 0.14);
    float cutShade = 0.55 + 0.45 * max(dot(N, keyDir), 0.0);
    color = mix(color * 0.45, cutTint * cutShade, 0.72);
  }
  color = mix(color, color + uSelectionTint * 0.035 + uSelectionTint * fresnel * 0.14, uSelected);

  // Subtle atmospheric fade toward studio backdrop (#1c1f25)
  float dist = length(uCameraPos - vWorldPos);
  float fog = smoothstep(32.0, 95.0, dist);
  color = mix(color, vec3(0.022, 0.025, 0.032), fog * 0.55);

  // Filmic tonemap + gamma encode
  color = acesToneMap(color);
  color = pow(color, vec3(1.0 / 2.2));
  fragColor = vec4(color, 1.0);
}
`;

export const WIRE_VERTEX_SHADER = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;

uniform mat4 uModel;
uniform mat4 uViewProjection;

out vec3 vWorldPos;

void main() {
  vec4 wp = uModel * vec4(aPosition, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = uViewProjection * wp;
}
`;

export const WIRE_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec3 vWorldPos;

uniform vec4 uColor;
uniform float uClipEnabled;
uniform vec3 uClipNormal;
uniform float uClipOffset;

out vec4 fragColor;

void main() {
  if (uClipEnabled > 0.5 && dot(vWorldPos, uClipNormal) - uClipOffset > 0.0) {
    discard;
  }
  fragColor = uColor;
}
`;

export const BG_VERTEX_SHADER = `#version 300 es
precision highp float;

out vec2 vUv;

void main() {
  // Full-screen triangle without any VBO
  vec2 positions[3] = vec2[](
    vec2(-1.0, -1.0),
    vec2( 3.0, -1.0),
    vec2(-1.0,  3.0)
  );
  vec2 p = positions[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.9999, 1.0);
}
`;

export const BG_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

void main() {
  // Subtle neutral studio backdrop matching Blender-inspired dark graphite
  vec3 bottom = vec3(0.095, 0.102, 0.118);
  vec3 mid = vec3(0.125, 0.133, 0.152);
  vec3 top = vec3(0.092, 0.098, 0.114);

  float h = clamp(vUv.y, 0.0, 1.0);
  vec3 col = h < 0.48
    ? mix(bottom, mid, smoothstep(0.0, 0.48, h))
    : mix(mid, top, smoothstep(0.48, 1.0, h));

  // Very slight radial vignette for focal calm
  vec2 d = vUv - vec2(0.5);
  col *= 1.0 - dot(d, d) * 0.22;

  fragColor = vec4(col, 1.0);
}
`;

export const GRID_VERTEX_SHADER = `#version 300 es
precision highp float;

uniform mat4 uViewProjection;
uniform vec3 uCameraPos;

out vec3 vNearPoint;
out vec3 vFarPoint;
out mat4 vInvVP;

void main() {
  vec2 positions[3] = vec2[](
    vec2(-1.0, -1.0),
    vec2( 3.0, -1.0),
    vec2(-1.0,  3.0)
  );
  vec2 p = positions[gl_VertexID];
  gl_Position = vec4(p, 0.0, 1.0);
  vNearPoint = vec3(p, -1.0);
  vFarPoint = vec3(p, 1.0);
  vInvVP = inverse(uViewProjection);
}
`;

export const GRID_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform mat4 uViewProjection;
uniform vec3 uCameraPos;
uniform float uShowAxes;
uniform float uGridStep;

in vec3 vNearPoint;
in vec3 vFarPoint;
in mat4 vInvVP;

out vec4 fragColor;

vec3 unproject(vec3 ndc) {
  vec4 p = vInvVP * vec4(ndc, 1.0);
  return p.xyz / p.w;
}

float gridLine(vec2 coord, float scale, float lineWidth) {
  vec2 c = coord / scale;
  vec2 grid = abs(fract(c - 0.5) - 0.5) / max(fwidth(c), vec2(1e-5));
  float line = min(grid.x, grid.y);
  return 1.0 - min(line / lineWidth, 1.0);
}

void main() {
  vec3 nearPt = unproject(vNearPoint);
  vec3 farPt = unproject(vFarPoint);
  float denom = farPt.y - nearPt.y;
  if (abs(denom) < 1e-6) discard;

  float t = -nearPt.y / denom;
  if (t <= 0.0) discard;

  vec3 worldPos = nearPt + t * (farPt - nearPt);

  // Project onto depth buffer with slight offset so y=0 planes cleanly sit on top of the floor grid
  vec4 clipPos = uViewProjection * vec4(worldPos, 1.0);
  float ndcDepth = clipPos.z / clipPos.w;
  gl_FragDepth = clamp(ndcDepth * 0.5 + 0.5 + 0.00018, 0.0, 1.0);

  float stepSize = max(uGridStep, 0.001);
  float minor = gridLine(worldPos.xz, stepSize, 1.15);
  float major = gridLine(worldPos.xz, stepSize * 5.0, 1.35);

  vec2 dXZ = max(fwidth(worldPos.xz), vec2(1e-5));
  float xAxis = uShowAxes * (1.0 - min(abs(worldPos.z) / (dXZ.y * 1.8), 1.0));
  float zAxis = uShowAxes * (1.0 - min(abs(worldPos.x) / (dXZ.x * 1.8), 1.0));

  float dist = length(worldPos.xz - uCameraPos.xz);
  float camDistFade = 1.0 - smoothstep(14.0, 48.0, length(worldPos.xz));
  float nearFade = 1.0 - smoothstep(26.0, 68.0, dist);
  float fade = camDistFade * nearFade;

  if (fade <= 0.005) discard;

  vec3 color = vec3(0.0);
  float alpha = 0.0;

  if (minor > 0.0) {
    color = vec3(0.30, 0.33, 0.39);
    alpha = minor * 0.24;
  }
  if (major > alpha) {
    color = vec3(0.46, 0.49, 0.56);
    alpha = max(alpha, major * 0.44);
  }
  if (zAxis > 0.05) {
    color = mix(color, vec3(0.28, 0.56, 0.94), zAxis);
    alpha = max(alpha, zAxis * 0.85);
  }
  if (xAxis > 0.05) {
    color = mix(color, vec3(0.90, 0.32, 0.30), xAxis);
    alpha = max(alpha, xAxis * 0.85);
  }

  alpha *= fade;
  if (alpha < 0.01) discard;
  fragColor = vec4(color, alpha);
}
`;

export const POINT_VERTEX_SHADER = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;

uniform mat4 uModel;
uniform mat4 uViewProjection;
uniform float uPointSize;

out vec3 vWorldPos;

void main() {
  vec4 wp = uModel * vec4(aPosition, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = uViewProjection * wp;
  gl_PointSize = uPointSize;
}
`;

export const POINT_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec3 vWorldPos;

uniform vec4 uColor;
uniform vec4 uBorderColor;
uniform float uClipEnabled;
uniform vec3 uClipNormal;
uniform float uClipOffset;

out vec4 fragColor;

void main() {
  if (uClipEnabled > 0.5 && dot(vWorldPos, uClipNormal) - uClipOffset > 0.0) {
    discard;
  }
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r = dot(d, d);
  if (r > 1.0) discard;
  float border = smoothstep(0.56, 0.72, r);
  vec3 col = mix(uColor.rgb, uBorderColor.rgb, border);
  fragColor = vec4(col, uColor.a);
}
`;

export const GIZMO_VERTEX_SHADER = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;

uniform mat4 uModel;
uniform mat4 uViewProjection;

out vec3 vNormal;

void main() {
  vNormal = mat3(uModel) * aNormal;
  gl_Position = uViewProjection * uModel * vec4(aPosition, 1.0);
}
`;

export const GIZMO_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec3 vNormal;
uniform vec4 uColor;

out vec4 fragColor;

void main() {
  vec3 n = normalize(vNormal);
  vec3 lightDir = normalize(vec3(0.45, 0.85, 0.35));
  float shade = 0.72 + 0.28 * max(dot(n, lightDir), 0.0);
  fragColor = vec4(uColor.rgb * shade, uColor.a);
}
`;

export function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error('Failed to create WebGL2 shader object');
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(`Shader compilation failed:\n${log}`);
  }
  return shader;
}

export function createProgram(
  gl: WebGL2RenderingContext,
  vertexSrc: string,
  fragmentSrc: string,
): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSrc);
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('Failed to create WebGL2 program object');
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? 'Unknown program link error';
    gl.deleteProgram(program);
    throw new Error(`Shader program link failed:\n${log}`);
  }
  return program;
}
