/**
 * The fragment shaders of texture-compressor.ts. One fragment is one 4 by 4 block of one mip level: it reads its 16 texels
 * and writes the block's 16 bytes into an RGBA32UI target, with the error it left in the depth, so that of several passes
 * (mode 6, then each split of mode 4) the depth test keeps the best block of each. The CPU twin and the block layouts are
 * in bc7.ts. No loop runs over candidates on purpose: each is its own draw, which keeps the programs small (Direct3D's
 * compiler unrolls and inlines everything).
 *
 * One colour output each: with two, Direct3D 11 (ANGLE) builds the program a second time at its first draw, on the thread
 * that draws (measured 0.8 s for mode 4 on an RTX 5070 Ti; with one output, 1 ms). The quality gate is a pass of its own.
 */
export const VERTEX = `#version 300 es
void main(){ gl_Position = vec4(vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2. - 1., 0., 1.); }`;

const COMMON = `
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
#ifdef ARRAY
uniform sampler2DArray uSource;
#define FETCH(q) texelFetch(uSource, ivec3(q, uLayer), uLevel)
#else
uniform sampler2D uSource;
#define FETCH(q) texelFetch(uSource, q, uLevel)
#endif
uniform int uLevel, uLayer;
uniform ivec2 uOrigin, uSize;
uniform bool uSrgb;
// uScale: a cutout's coverage (alpha-coverage.ts). uWeights: how much each channel's error counts.
uniform vec4 uScale, uWeights;
out uvec4 oBlock;
vec4 P[16];
float gError = 0.;
void load(){
  ivec2 base = (ivec2(gl_FragCoord.xy) + uOrigin) * 4;
  for (int i = 0; i < 16; i++) {
    vec4 c = FETCH(min(base + ivec2(i & 3, i >> 2), uSize - 1));
    // An sRGB texture reads as linear light: back to the stored bytes, which BC7's sRGB blocks interpolate.
    if (uSrgb) c.rgb = mix(c.rgb * 12.92, 1.055 * pow(c.rgb, vec3(.41666667)) - .055, step(vec3(.0031308), c.rgb));
    P[i] = floor(min(c * uScale, vec4(1.)) * 255. + .5);
  }
}
void measure(vec4 d, vec4 p){ vec4 e = d - p; gError += dot(uWeights, e * e); }
void finish(uvec4 words){ oBlock = words; gl_FragDepth = min(gError / 8e6, 1.); }`;

export const MODE6 = `${COMMON}
const float W4[16] = float[16](0.,4.,9.,13.,17.,21.,26.,30.,34.,38.,43.,47.,51.,55.,60.,64.);
int indexOf(vec4 a, vec4 b, vec4 p){
  vec4 d = b - a;
  float len = dot(d * d, uWeights);
  return len > 0. ? int(clamp(dot((p - a) * uWeights, d) / len, 0., 1.) * 15. + .5) : 0;
}
vec4 mixAt(vec4 a, vec4 b, int i){ float w = W4[i]; return floor(((64. - w) * a + w * b + 32.) / 64.); }
vec4 unit(vec4 v){ float l = length(v); return l > 1e-6 ? v / l : vec4(0.); }
void main(){
  load();
  vec4 sw = sqrt(uWeights), mean = vec4(0.);
  for (int i = 0; i < 16; i++) mean += P[i] / 16.;
  mat4 cov = mat4(0.);
  for (int i = 0; i < 16; i++) { vec4 d = (P[i] - mean) * sw; cov += outerProduct(d, d); }
  vec4 axis = cov[0];
  float longest = cov[0][0];
  if (cov[1][1] > longest) { longest = cov[1][1]; axis = cov[1]; }
  if (cov[2][2] > longest) { longest = cov[2][2]; axis = cov[2]; }
  if (cov[3][3] > longest) { longest = cov[3][3]; axis = cov[3]; }
  axis = unit(axis);
  for (int n = 0; n < 6; n++) axis = unit(cov * axis);
  float lo = 0., hi = 0.;
  for (int i = 0; i < 16; i++) { float t = dot((P[i] - mean) * sw, axis); lo = min(lo, t); hi = max(hi, t); }
  vec4 a = clamp(mean + axis * lo / sw, 0., 255.), b = clamp(mean + axis * hi / sw, 0., 255.);
  for (int round = 0; round < 2; round++) {
    float aa = 0., ab = 0., bb = 0.;
    vec4 ax = vec4(0.), bx = vec4(0.);
    for (int i = 0; i < 16; i++) {
      float w = W4[indexOf(a, b, P[i])] / 64., u = 1. - w;
      aa += u * u; ab += u * w; bb += w * w; ax += u * P[i]; bx += w * P[i];
    }
    float det = aa * bb - ab * ab;
    if (det >= 1e-4) { a = clamp((bb * ax - ab * bx) / det, 0., 255.); b = clamp((aa * bx - ab * ax) / det, 0., 255.); }
  }
  vec4 e0 = vec4(0.), e1 = vec4(0.);
  float p0 = 0., p1 = 0., best = 1e30;
  for (int pair = 0; pair < 4; pair++) {
    float q0 = float(pair & 1), q1 = float(pair >> 1);
    vec4 x = clamp(floor((a - q0) / 2. + .5), 0., 127.), y = clamp(floor((b - q1) / 2. + .5), 0., 127.);
    vec4 cx = x * 2. + q0, cy = y * 2. + q1;
    float sum = 0.;
    for (int i = 0; i < 16; i++) { vec4 e = mixAt(cx, cy, indexOf(cx, cy, P[i])) - P[i]; sum += dot(uWeights, e * e); }
    if (sum < best) { best = sum; e0 = x; e1 = y; p0 = q0; p1 = q1; }
  }
  vec4 c0 = e0 * 2. + p0, c1 = e1 * 2. + p1;
  int idx[16];
  for (int i = 0; i < 16; i++) { idx[i] = indexOf(c0, c1, P[i]); measure(mixAt(c0, c1, idx[i]), P[i]); }
  // The anchor's top bit is not stored.
  if (idx[0] >= 8) {
    vec4 e = e0; e0 = e1; e1 = e; float p = p0; p0 = p1; p1 = p;
    for (int i = 0; i < 16; i++) idx[i] = 15 - idx[i];
  }
  uvec4 u0 = uvec4(e0), u1 = uvec4(e1);
  uvec4 words = uvec4(64u | u0.r << 7 | u1.r << 14 | u0.g << 21 | (u1.g & 15u) << 28,
    u1.g >> 4 | u0.b << 3 | u1.b << 10 | u0.a << 17 | u1.a << 24 | uint(p0) << 31,
    uint(p1) | uint(idx[0]) << 1, 0u);
  for (int i = 1; i < 8; i++) words.z |= uint(idx[i]) << (i * 4);
  for (int i = 8; i < 16; i++) words.w |= uint(idx[i]) << ((i - 8) * 4);
  finish(words);
}`;

export const MODE4 = `${COMMON}
// Which channel goes into alpha (0 none, 1 red, 2 green, 3 blue), and whether the colour gets the 3-bit indices.
uniform int uRotation, uSelect;
vec4 swapped(vec4 v){ return uRotation == 1 ? v.agbr : uRotation == 2 ? v.rabg : uRotation == 3 ? v.rgab : v; }
// The specification's 2 and 3-bit weights are these roundings: no table to index (Direct3D builds those slowly).
float weightOf(float t, float top){ return floor(floor(clamp(t, 0., 1.) * top + .5) * 64. / top + .5); }
vec3 unit3(vec3 v){ float l = length(v); return l > 1e-6 ? v / l : vec3(0.); }
float along(vec3 a, vec3 b, vec3 p, vec3 w){
  vec3 d = b - a;
  float len = dot(d * d, w);
  return len > 0. ? dot((p - a) * w, d) / len : 0.;
}
void main(){
  load();
  for (int i = 0; i < 16; i++) P[i] = swapped(P[i]);
  float cTop = uSelect == 0 ? 3. : 7., aTop = uSelect == 0 ? 7. : 3.;
  vec3 cw = max(swapped(uWeights).rgb, vec3(.02)), sw = sqrt(cw);
  // The shared colour channels: ends on their principal axis, then least squares.
  vec3 mean = vec3(0.);
  float lo1 = 255., hi1 = 0.;
  for (int i = 0; i < 16; i++) { mean += P[i].rgb / 16.; lo1 = min(lo1, P[i].a); hi1 = max(hi1, P[i].a); }
  mat3 cov = mat3(0.);
  for (int i = 0; i < 16; i++) { vec3 d = (P[i].rgb - mean) * sw; cov += outerProduct(d, d); }
  vec3 axis = cov[0];
  float longest = cov[0][0];
  if (cov[1][1] > longest) { longest = cov[1][1]; axis = cov[1]; }
  if (cov[2][2] > longest) { longest = cov[2][2]; axis = cov[2]; }
  axis = unit3(axis);
  for (int n = 0; n < 6; n++) axis = unit3(cov * axis);
  float lo = 0., hi = 0.;
  for (int i = 0; i < 16; i++) { float t = dot((P[i].rgb - mean) * sw, axis); lo = min(lo, t); hi = max(hi, t); }
  vec3 a = clamp(mean + axis * lo / sw, 0., 255.), b = clamp(mean + axis * hi / sw, 0., 255.);
  for (int round = 0; round < 2; round++) {
    float aa = 0., ab = 0., bb = 0.;
    vec3 ax = vec3(0.), bx = vec3(0.);
    for (int i = 0; i < 16; i++) {
      vec3 p = P[i].rgb;
      float w = weightOf(along(a, b, p, cw), cTop) / 64., u = 1. - w;
      aa += u * u; ab += u * w; bb += w * w; ax += u * p; bx += w * p;
    }
    float det = aa * bb - ab * ab;
    if (det >= 1e-4) { a = clamp((bb * ax - ab * bx) / det, 0., 255.); b = clamp((aa * bx - ab * ax) / det, 0., 255.); }
  }
  // The channel on its own.
  for (int round = 0; round < 2; round++) {
    float aa = 0., ab = 0., bb = 0., ax = 0., bx = 0.;
    for (int i = 0; i < 16; i++) {
      float s = P[i].a;
      float w = weightOf(hi1 != lo1 ? (s - lo1) / (hi1 - lo1) : 0., aTop) / 64., u = 1. - w;
      aa += u * u; ab += u * w; bb += w * w; ax += u * s; bx += w * s;
    }
    float det = aa * bb - ab * ab;
    if (det >= 1e-4) { float x = clamp((bb * ax - ab * bx) / det, 0., 255.); hi1 = clamp((aa * bx - ab * ax) / det, 0., 255.); lo1 = x; }
  }
  // 5-bit colour ends and 6-bit ends, and what the GPU expands them to.
  vec3 q0 = floor(a * 31. / 255. + .5), q1 = floor(b * 31. / 255. + .5);
  vec3 c0 = q0 * 8. + floor(q0 / 4.), c1 = q1 * 8. + floor(q1 / 4.);
  float s0 = floor(lo1 * 63. / 255. + .5), s1 = floor(hi1 * 63. / 255. + .5);
  float a0 = s0 * 4. + floor(s0 / 16.), a1 = s1 * 4. + floor(s1 / 16.);
  // Indices gathered as bits, 2 or 3 a texel (8 texels a word for 3 bits).
  uint two = 0u, low = 0u, high = 0u;
  for (int i = 0; i < 16; i++) {
    float cwt = weightOf(along(c0, c1, P[i].rgb, cw), cTop), awt = weightOf(a1 != a0 ? (P[i].a - a0) / (a1 - a0) : 0., aTop);
    vec3 rgb = floor(((64. - cwt) * c0 + cwt * c1 + 32.) / 64.);
    float one = floor(((64. - awt) * a0 + awt * a1 + 32.) / 64.);
    measure(swapped(vec4(rgb, one)), swapped(P[i]));
    uint colour = uint(floor(cwt * cTop / 64. + .5)), alpha = uint(floor(awt * aTop / 64. + .5));
    uint small = uSelect == 0 ? colour : alpha, big = uSelect == 0 ? alpha : colour;
    two |= small << (i * 2);
    if (i < 8) low |= big << (i * 3); else high |= big << ((i - 8) * 3);
  }
  // A set whose anchor (texel 0) has its top bit set: its ends swapped, its indices counted from the other end.
  bool turnSmall = (two & 2u) != 0u, turnBig = (low & 4u) != 0u;
  if (turnSmall) two = ~two;
  if (turnBig) { low ^= 0xffffffu; high ^= 0xffffffu; }
  bool turnColour = uSelect == 0 ? turnSmall : turnBig, turnAlpha = uSelect == 0 ? turnBig : turnSmall;
  if (turnColour) { vec3 q = q0; q0 = q1; q1 = q; }
  if (turnAlpha) { float s = s0; s0 = s1; s1 = s; }
  // The anchors' top bits are not stored: 31 bits of the 2-bit set, 47 of the 3-bit one.
  uint small = (two & 1u) | (two >> 2) << 1;
  uint bigLow = (low & 3u) | (low >> 3) << 2 | high << 23, bigHigh = high >> 9;
  uvec3 u0 = uvec3(q0), u1 = uvec3(q1);
  uint x0 = uint(s0), x1 = uint(s1);
  finish(uvec4(
    16u | uint(uRotation) << 5 | uint(uSelect) << 7 | u0.r << 8 | u1.r << 13 | u0.g << 18 | u1.g << 23 | u0.b << 28,
    u0.b >> 4 | u1.b << 1 | x0 << 6 | x1 << 12 | small << 18,
    small >> 14 | bigLow << 17,
    bigLow >> 15 | bigHigh << 17));
}`;

/**
 * The quality gate: level 0 decoded by the GPU (a temporary BC7 texture) against the source, its squared errors (colour,
 * alpha) and the angles between the two as normals summed over 16 by 16 texels a fragment, for the CPU to add up.
 */
export const COMPARE = `
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
#ifdef ARRAY
uniform sampler2DArray uSource;
#define FETCH(q) texelFetch(uSource, ivec3(q, uLayer), 0)
#else
uniform sampler2D uSource;
#define FETCH(q) texelFetch(uSource, q, 0)
#endif
uniform sampler2D uDecoded;
uniform ivec2 uSize;
uniform int uLayer;
uniform bool uNormal;
out vec4 oSum;
void main(){
  ivec2 base = ivec2(gl_FragCoord.xy) * 16;
  vec4 sum = vec4(0.);
  for (int y = 0; y < 16; y++) for (int x = 0; x < 16; x++) {
    ivec2 p = base + ivec2(x, y);
    if (p.x >= uSize.x || p.y >= uSize.y) continue;
    vec4 a = FETCH(p) * 255., b = texelFetch(uDecoded, p, 0) * 255., e = a - b;
    float angle = uNormal ? acos(clamp(dot(normalize(a.rgb / 127.5 - 1.), normalize(b.rgb / 127.5 - 1.)), -1., 1.)) : 0.;
    sum += vec4(dot(e.rgb, e.rgb), e.a * e.a, angle, 0.);
  }
  oSum = sum;
}`;
