/**
 * @module gl/shaders
 * WebGL2 GLSL ES 3.00 vertex and fragment shaders for ChromaLint's 60fps perceptual
 * OKLab/OKLCH grading, dual-layer compositing, gamut-mask snapping, diagnostic
 * overlays, and CVD/display proofing pipeline.
 */

export const FULLSCREEN_VERTEX_SHADER = `#version 300 es
precision highp float;

const vec2 POSITIONS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);

out vec2 vUv;

void main() {
  vec2 pos = POSITIONS[gl_VertexID];
  // Flip Y so (0, 0) is top-left matching HTML Canvas / ImageData coordinates
  vec2 uv = 0.5 * pos + 0.5;
  vUv = vec2(uv.x, 1.0 - uv.y);
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

export const CHROMA_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

// Textures
uniform sampler2D uMainTex;     // Foreground character artwork or Game Sprite/UI
uniform sampler2D uBgTex;       // Optional Game Art background layer
uniform sampler2D uMaskTex;     // L2 Mask Atlas: R = regionId/255 (1..16), G = weight (0..1)

// Canvas / Dual-layer parameters
uniform vec2 uCanvasSize;       // Output canvas / artwork dimensions in px
uniform vec2 uMainSize;         // Main (sprite/character) texture dimensions in px
uniform vec2 uBgSize;           // Background texture dimensions in px
uniform int uHasBg;             // 1 when Game Art dual-layer compositing is active
uniform int uHasMask;           // 1 when L2 Mask Atlas texture is bound
uniform vec4 uSpriteTransform;  // (offsetX px, offsetY px, scale, 1.0)
uniform vec3 uMatteColor;       // Neutral studio matte (#3A3A3A or #808080)

// Global OKLCH Grading
uniform vec4 uGlobalLCH;        // (deltaL, deltaC, deltaH deg, contrast)
uniform vec2 uGlobalTone;       // (shadowLift, highlightPull)

// L1 Soft Selection (OKLab anisotropic Mahalanobis)
uniform int uSelectEnabled;
uniform vec3 uSelectColor;      // Target OKLab (L, a, b)
uniform vec3 uSelectRadius;     // Anisotropic radii (rL, rA, rB)
uniform vec4 uSelectLCH;        // (deltaL, deltaC, deltaH deg, feather)
uniform vec2 uSelectTone;       // (shadowLift, highlightPull)

// L2 Per-Region Grading (up to 16 regions, index 0..15 corresponds to regionId 1..16)
uniform vec4 uRegionLCH[16];    // (deltaL, deltaC, deltaH deg, contrast)
uniform vec4 uRegionTone[16];   // (shadowLift, highlightPull, locked, enabled)

// 3-Way Environmental Lighting
uniform vec3 uShadowTint;       // OKLab chroma/lightness shift (dL, da, db)
uniform vec3 uMidTint;          // OKLab shift (dL, da, db)
uniform vec3 uHighlightTint;    // OKLab shift (dL, da, db)
uniform float uShadowHueShift;  // Degrees rotated in shadow region
uniform float uThreeWayStrength;// [0, 1]

// Gamut Mask Polygon in OKLab (a, b) plane
uniform int uGamutPolyCount;    // 0..16
uniform vec2 uGamutPoly[16];
uniform float uGamutSnapStrength;
uniform int uGamutHighlightOutliers;
uniform float uTime;

// Diagnostic Overlays & Proofing
// overlayMode: 0=normal, 1=value-3, 2=value-5, 3=contour-merge, 4=saliency-heatmap, 5=squint
uniform int uOverlayMode;
uniform int uSquintEnabled;
uniform vec2 uValueThresholds;  // Multi-Otsu [t1, t2] for 3-value posterize
// cvdMode: 0=none, 1=protanopia, 2=deuteranopia, 3=tritanopia, 4=tn65srgb, 5=sunlight
uniform int uCvdMode;

// Split-Screen Wiper & Flash Original
// splitMode: 0=off, 1=vertical, 2=horizontal, 3=diagonal
uniform int uSplitMode;
uniform float uSplitRatio;
uniform int uFlashOriginal;

// Game Art Live Silhouette Halo Points (up to 64)
// xy = normalized canvas UV, z = risk (0=safe, 1=warn, 2=melt), w = radius in UV
uniform int uHaloCount;
uniform vec4 uHaloPoints[64];

const float PI = 3.14159265358979323846;
const float DEG_TO_RAD = 0.017453292519943295;

// --- Exact IEC 61966-2-1 sRGB EOTF / OETF ---
float srgbToLinearCh(float c) {
  float a = abs(c);
  float lin = a <= 0.04045 ? (a / 12.92) : pow((a + 0.055) / 1.055, 2.4);
  return c < 0.0 ? -lin : lin;
}

vec3 srgbToLinear(vec3 rgb) {
  return vec3(srgbToLinearCh(rgb.r), srgbToLinearCh(rgb.g), srgbToLinearCh(rgb.b));
}

float linearToSrgbCh(float c) {
  float a = abs(c);
  float s = a <= 0.0031308 ? (12.92 * a) : (1.055 * pow(a, 1.0 / 2.4) - 0.055);
  return c < 0.0 ? -s : s;
}

vec3 linearToSrgb(vec3 rgb) {
  return vec3(linearToSrgbCh(rgb.r), linearToSrgbCh(rgb.g), linearToSrgbCh(rgb.b));
}

float cbrtSigned(float x) {
  return x < 0.0 ? -pow(-x, 1.0 / 3.0) : pow(x, 1.0 / 3.0);
}

// --- Exact Björn Ottosson Linear sRGB <-> OKLab ---
vec3 linearRgbToOklab(vec3 rgb) {
  float l = 0.4122214708 * rgb.r + 0.5363325363 * rgb.g + 0.0514459929 * rgb.b;
  float m = 0.2119034982 * rgb.r + 0.6806995451 * rgb.g + 0.1073969566 * rgb.b;
  float s = 0.0883024619 * rgb.r + 0.2817188376 * rgb.g + 0.6299787005 * rgb.b;

  float l_ = cbrtSigned(l);
  float m_ = cbrtSigned(m);
  float s_ = cbrtSigned(s);

  return vec3(
    0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
  );
}

vec3 oklabToLinearRgb(vec3 lab) {
  float l_ = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z;
  float m_ = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z;
  float s_ = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;

  float l = l_ * l_ * l_;
  float m = m_ * m_ * m_;
  float s = s_ * s_ * s_;

  return vec3(
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  );
}

bool isLinearInGamut(vec3 rgb) {
  const float eps = 1e-5;
  return rgb.r >= -eps && rgb.r <= 1.0 + eps &&
         rgb.g >= -eps && rgb.g <= 1.0 + eps &&
         rgb.b >= -eps && rgb.b <= 1.0 + eps;
}

// 6-step binary search gamut clipping preserving OKLab Lightness L
vec3 gamutClipPreserveL(vec3 lab) {
  float L = clamp(lab.x, 0.0, 1.0);
  if (L <= 0.0001 || L >= 0.9999) {
    return vec3(L, 0.0, 0.0);
  }
  vec3 candidate = vec3(L, lab.y, lab.z);
  if (isLinearInGamut(oklabToLinearRgb(candidate))) {
    return candidate;
  }
  float lo = 0.0;
  float hi = 1.0;
  for (int i = 0; i < 6; i++) {
    float mid = 0.5 * (lo + hi);
    vec3 testLab = vec3(L, lab.y * mid, lab.z * mid);
    if (isLinearInGamut(oklabToLinearRgb(testLab))) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return vec3(L, lab.y * lo, lab.z * lo);
}

// --- OKLab <-> OKLCH grading helper ---
vec3 applyOklchGrade(vec3 lab, float dL, float dC, float dHdeg, float contrast, float shadowLift, float highlightPull, float weight) {
  if (weight <= 0.0001) return lab;

  float L = lab.x;
  // Contrast around perceptual mid-gray L=0.55
  float Lc = clamp((L - 0.55) * (1.0 + contrast) + 0.55, 0.0, 1.0);
  // Shadow lift affects dark pixels (L < 0.45)
  float shadowMask = 1.0 - smoothstep(0.0, 0.48, Lc);
  // Highlight pull affects bright pixels (L > 0.55)
  float hiMask = smoothstep(0.52, 1.0, Lc);

  float newL = clamp(Lc + dL + shadowLift * shadowMask * 0.35 - highlightPull * hiMask * 0.35, 0.0, 1.0);

  float C = length(lab.yz);
  float h = atan(lab.z, lab.y);
  float newC = max(0.0, C * max(0.0, 1.0 + dC));
  float newH = h + dHdeg * DEG_TO_RAD;

  vec3 graded = vec3(newL, newC * cos(newH), newC * sin(newH));
  return mix(lab, graded, clamp(weight, 0.0, 1.0));
}

// --- 3-Way Environmental Lighting ---
vec3 applyThreeWayLighting(vec3 lab) {
  if (uThreeWayStrength <= 0.0001) return lab;

  float L = clamp(lab.x, 0.0, 1.0);
  float wShadow = 1.0 - smoothstep(0.08, 0.50, L);
  float wHi = smoothstep(0.50, 0.92, L);
  float wMid = max(0.0, 1.0 - wShadow - wHi);

  vec3 shift = uShadowTint * wShadow + uMidTint * wMid + uHighlightTint * wHi;
  vec3 outLab = lab + shift * uThreeWayStrength;

  // Shadow hue shift rotation in (a, b) plane
  if (abs(uShadowHueShift) > 0.01 && wShadow > 0.001) {
    float ang = uShadowHueShift * DEG_TO_RAD * wShadow * uThreeWayStrength;
    float cs = cos(ang);
    float sn = sin(ang);
    vec2 ab = outLab.yz;
    outLab.yz = vec2(ab.x * cs - ab.y * sn, ab.x * sn + ab.y * cs);
  }
  outLab.x = clamp(outLab.x, 0.0, 1.0);
  return outLab;
}

// --- Point-in-Polygon & Closest Edge Projection in OKLab (a,b) plane ---
bool pointInGamutPoly(vec2 p) {
  bool inside = false;
  int n = uGamutPolyCount;
  for (int i = 0; i < 16; i++) {
    if (i >= n) break;
    int j = (i + n - 1) % n;
    vec2 vi = uGamutPoly[i];
    vec2 vj = uGamutPoly[j];
    bool cond = ((vi.y > p.y) != (vj.y > p.y)) &&
                (p.x < (vj.x - vi.x) * (p.y - vi.y) / (vj.y - vi.y + 1e-7) + vi.x);
    if (cond) inside = !inside;
  }
  return inside;
}

vec2 closestPointOnGamutPoly(vec2 p) {
  vec2 best = p;
  float bestDist2 = 1e9;
  int n = uGamutPolyCount;
  for (int i = 0; i < 16; i++) {
    if (i >= n) break;
    int j = (i + 1) % n;
    vec2 a = uGamutPoly[i];
    vec2 b = uGamutPoly[j];
    vec2 ab = b - a;
    float len2 = dot(ab, ab);
    float t = len2 > 1e-8 ? clamp(dot(p - a, ab) / len2, 0.0, 1.0) : 0.0;
    vec2 q = a + ab * t;
    float d2 = dot(p - q, p - q);
    if (d2 < bestDist2) {
      bestDist2 = d2;
      best = q;
    }
  }
  return best;
}

// --- CVD & Display Proofing (Machado 2009 + TN 65% sRGB + Sunlight) ---
vec3 applyCvdLinear(vec3 lin) {
  vec3 c = clamp(lin, 0.0, 1.0);
  if (uCvdMode == 0) return c;

  if (uCvdMode == 1) {
    // Protanopia
    return clamp(vec3(
      0.152286 * c.r + 1.052583 * c.g - 0.204868 * c.b,
      0.114503 * c.r + 0.786281 * c.g + 0.099216 * c.b,
      -0.003882 * c.r - 0.048116 * c.g + 1.051998 * c.b
    ), 0.0, 1.0);
  }
  if (uCvdMode == 2) {
    // Deuteranopia
    return clamp(vec3(
      0.367322 * c.r + 0.860646 * c.g - 0.227968 * c.b,
      0.280085 * c.r + 0.672501 * c.g + 0.047413 * c.b,
      -0.011820 * c.r + 0.042940 * c.g + 0.968881 * c.b
    ), 0.0, 1.0);
  }
  if (uCvdMode == 3) {
    // Tritanopia
    return clamp(vec3(
      1.255528 * c.r - 0.076749 * c.g - 0.178779 * c.b,
      -0.078411 * c.r + 0.930809 * c.g + 0.147602 * c.b,
      0.004733 * c.r + 0.691367 * c.g + 0.303900 * c.b
    ), 0.0, 1.0);
  }
  if (uCvdMode == 4) {
    // TN 65% sRGB
    float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec3 comp = clamp(0.015 + 0.96 * (vec3(y) + 0.65 * (c - vec3(y))), 0.0, 1.0);
    vec3 s = pow(clamp(linearToSrgb(comp), 0.0, 1.0), vec3(0.88));
    return clamp(srgbToLinear(s), 0.0, 1.0);
  }
  // 5: Sunlight outdoor glare
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float glare = 0.18;
  float range = (1.0 - glare) * 0.86;
  return clamp(glare + range * (vec3(y) + 0.78 * (c - vec3(y))), 0.0, 1.0);
}

// --- Sample composite scene at UV (handles dual-layer Game Art sprite transform) ---
vec4 sampleSceneRaw(vec2 uv, out vec2 maskData) {
  maskData = vec2(0.0);
  if (uHasBg == 0) {
    vec4 mainCol = texture(uMainTex, uv);
    if (uHasMask == 1) {
      maskData = texture(uMaskTex, uv).rg;
    }
    return mainCol;
  }

  vec4 bgCol = texture(uBgTex, uv);

  // Transform canvas UV into sprite UV
  vec2 px = uv * uCanvasSize;
  float sc = max(0.05, uSpriteTransform.z);
  vec2 spPx = (px - uSpriteTransform.xy) / sc;
  vec2 spUv = spPx / max(vec2(1.0), uMainSize);

  vec4 fgCol = vec4(0.0);
  if (spUv.x >= 0.0 && spUv.x <= 1.0 && spUv.y >= 0.0 && spUv.y <= 1.0) {
    fgCol = texture(uMainTex, spUv);
    if (uHasMask == 1) {
      maskData = texture(uMaskTex, spUv).rg;
    }
  }

  // Straight alpha composite foreground sprite over background
  float a = fgCol.a;
  vec3 rgb = mix(bgCol.rgb, fgCol.rgb, a);
  float outA = a + bgCol.a * (1.0 - a);
  return vec4(rgb, outA);
}

// Grade a single sRGB pixel through the full perceptual OKLab pipeline
vec3 gradeSrgbPixel(vec3 srgb, vec2 maskData, out bool outOfGamutMask) {
  outOfGamutMask = false;
  vec3 lin = srgbToLinear(srgb);
  vec3 lab = linearRgbToOklab(lin);

  // 1. L2 Per-Region Grading (if masked)
  int regionId = int(floor(maskData.x * 255.0 + 0.5));
  bool regionLocked = false;
  if (uHasMask == 1 && regionId >= 1 && regionId <= 16) {
    int idx = regionId - 1;
    vec4 rLch = uRegionLCH[idx];
    vec4 rTone = uRegionTone[idx];
    regionLocked = rTone.z > 0.5;
    if (rTone.w > 0.5 && !regionLocked) {
      lab = applyOklchGrade(lab, rLch.x, rLch.y, rLch.z, rLch.w, rTone.x, rTone.y, maskData.y);
    }
  }

  // 2. L1 Soft Selection (anisotropic Mahalanobis distance in OKLab)
  if (uSelectEnabled == 1 && !regionLocked) {
    vec3 diff = lab - uSelectColor;
    vec3 rad = max(vec3(0.005), uSelectRadius);
    float dist = length(diff / rad);
    float feather = max(0.05, uSelectLCH.w);
    float selWeight = 1.0 - smoothstep(1.0 - feather, 1.0 + feather, dist);
    lab = applyOklchGrade(lab, uSelectLCH.x, uSelectLCH.y, uSelectLCH.z, 0.0, uSelectTone.x, uSelectTone.y, selWeight);
  }

  // 3. Global OKLCH Grading
  if (!regionLocked) {
    lab = applyOklchGrade(lab, uGlobalLCH.x, uGlobalLCH.y, uGlobalLCH.z, uGlobalLCH.w, uGlobalTone.x, uGlobalTone.y, 1.0);
  }

  // 4. 3-Way Environmental Lighting
  lab = applyThreeWayLighting(lab);

  // 5. Interactive Gamut Mask Soft-Snap
  if (uGamutPolyCount >= 3) {
    bool inside = pointInGamutPoly(lab.yz);
    if (!inside) {
      outOfGamutMask = true;
      if (uGamutSnapStrength > 0.001) {
        vec2 projected = closestPointOnGamutPoly(lab.yz);
        lab.yz = mix(lab.yz, projected, clamp(uGamutSnapStrength, 0.0, 1.0));
      }
    }
  }

  // 6. Luminance-preserving 6-step sRGB gamut clip
  lab = gamutClipPreserveL(lab);
  vec3 gradedLin = oklabToLinearRgb(lab);
  return clamp(linearToSrgb(gradedLin), 0.0, 1.0);
}

// Compute squint Gaussian blur (13-tap 2D cross/ring kernel for crisp 60fps single-pass squint)
vec4 sampleSquint(vec2 uv) {
  vec2 texel = 1.0 / max(vec2(1.0), uCanvasSize);
  float r = 6.0;
  vec2 dummyMask;
  vec4 acc = sampleSceneRaw(uv, dummyMask) * 0.22;
  const vec2 OFFSETS[12] = vec2[12](
    vec2( 1.0,  0.0), vec2(-1.0,  0.0), vec2( 0.0,  1.0), vec2( 0.0, -1.0),
    vec2( 0.707,  0.707), vec2(-0.707,  0.707), vec2( 0.707, -0.707), vec2(-0.707, -0.707),
    vec2( 2.0,  0.0), vec2(-2.0,  0.0), vec2( 0.0,  2.0), vec2( 0.0, -2.0)
  );
  const float WEIGHTS[12] = float[12](
    0.09, 0.09, 0.09, 0.09,
    0.075, 0.075, 0.075, 0.075,
    0.03, 0.03, 0.03, 0.03
  );
  for (int i = 0; i < 12; i++) {
    vec2 suv = clamp(uv + OFFSETS[i] * texel * r, 0.0, 1.0);
    acc += sampleSceneRaw(suv, dummyMask) * WEIGHTS[i];
  }
  return acc;
}

// Inferno-like perceptual heatmap ramp for Saliency overlay
vec3 heatmapColor(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c0 = vec3(0.05, 0.04, 0.18);
  vec3 c1 = vec3(0.45, 0.10, 0.48);
  vec3 c2 = vec3(0.92, 0.32, 0.16);
  vec3 c3 = vec3(0.99, 0.92, 0.45);
  if (t < 0.33) return mix(c0, c1, t / 0.33);
  if (t < 0.66) return mix(c1, c2, (t - 0.33) / 0.33);
  return mix(c2, c3, (t - 0.66) / 0.34);
}

void main() {
  vec2 maskData;
  vec4 raw = (uOverlayMode == 5 || uSquintEnabled == 1)
    ? sampleSquint(vUv)
    : sampleSceneRaw(vUv, maskData);

  if (uOverlayMode == 5 || uSquintEnabled == 1) {
    // Fetch mask at center UV for squint mode
    vec2 centerMask;
    sampleSceneRaw(vUv, centerMask);
    maskData = centerMask;
  }

  // Check split-screen wiper side: true = show original (before)
  bool showBefore = (uFlashOriginal == 1);
  float wiperEdge = 1.0;
  if (!showBefore && uSplitMode != 0) {
    float coord = vUv.x;
    if (uSplitMode == 2) coord = vUv.y;
    else if (uSplitMode == 3) coord = 0.5 * (vUv.x + vUv.y);
    showBefore = coord < uSplitRatio;
    wiperEdge = abs(coord - uSplitRatio);
  }

  bool outOfGamutMask = false;
  vec3 displaySrgb = showBefore
    ? raw.rgb
    : gradeSrgbPixel(raw.rgb, maskData, outOfGamutMask);

  // Optional pulsing highlight for pixels outside Gamut Mask polygon
  if (!showBefore && outOfGamutMask && uGamutHighlightOutliers == 1 && raw.a > 0.05) {
    float pulse = 0.45 + 0.35 * sin(uTime * 5.0);
    displaySrgb = mix(displaySrgb, vec3(1.0, 0.22, 0.45), pulse * 0.65);
  }

  // Diagnostic overlays (applied on the graded side, or full screen if no wiper)
  if (!showBefore && uOverlayMode >= 1 && uOverlayMode <= 4) {
    vec3 lab = linearRgbToOklab(srgbToLinear(displaySrgb));
    if (uOverlayMode == 1) {
      // 3-Value Posterize using Multi-Otsu thresholds
      float v = lab.x < uValueThresholds.x ? 0.16 : (lab.x < uValueThresholds.y ? 0.52 : 0.88);
      displaySrgb = vec3(v);
    } else if (uOverlayMode == 2) {
      // 5-Value Posterize
      float stepVal = floor(clamp(lab.x, 0.0, 0.999) * 5.0) / 4.0;
      displaySrgb = vec3(mix(0.10, 0.92, stepVal));
    } else if (uOverlayMode == 3) {
      // Equal-Luminance Contour Merge detection (Scharr/Sobel approx on chroma vs lightness)
      vec2 texel = 1.0 / max(vec2(1.0), uCanvasSize);
      vec2 dmR;
      vec2 dmL;
      vec2 dmU;
      vec2 dmD;
      vec3 cR = sampleSceneRaw(clamp(vUv + vec2(texel.x, 0.0), 0.0, 1.0), dmR).rgb;
      vec3 cL = sampleSceneRaw(clamp(vUv - vec2(texel.x, 0.0), 0.0, 1.0), dmL).rgb;
      vec3 cU = sampleSceneRaw(clamp(vUv - vec2(0.0, texel.y), 0.0, 1.0), dmU).rgb;
      vec3 cD = sampleSceneRaw(clamp(vUv + vec2(0.0, texel.y), 0.0, 1.0), dmD).rgb;
      bool og;
      vec3 labR = linearRgbToOklab(srgbToLinear(gradeSrgbPixel(cR, dmR, og)));
      vec3 labL = linearRgbToOklab(srgbToLinear(gradeSrgbPixel(cL, dmL, og)));
      vec3 labU = linearRgbToOklab(srgbToLinear(gradeSrgbPixel(cU, dmU, og)));
      vec3 labD = linearRgbToOklab(srgbToLinear(gradeSrgbPixel(cD, dmD, og)));

      float gradL = length(vec2(labR.x - labL.x, labD.x - labU.x));
      float gradAB = length(vec2(length(labR.yz - labL.yz), length(labD.yz - labU.yz)));
      float mergeScore = smoothstep(0.03, 0.11, gradAB) * (1.0 - smoothstep(0.02, 0.055, gradL));
      vec3 grayBase = vec3(lab.x * 0.75);
      displaySrgb = mix(grayBase, vec3(1.0, 0.18, 0.30), clamp(mergeScore * 1.4, 0.0, 1.0));
    } else if (uOverlayMode == 4) {
      // Saliency Heatmap (chroma prominence + local contrast on graded pixels)
      vec2 texel = 3.0 / max(vec2(1.0), uCanvasSize);
      vec2 dmR;
      vec2 dmL;
      vec2 dmU;
      vec2 dmD;
      vec3 cR = sampleSceneRaw(clamp(vUv + vec2(texel.x, 0.0), 0.0, 1.0), dmR).rgb;
      vec3 cL = sampleSceneRaw(clamp(vUv - vec2(texel.x, 0.0), 0.0, 1.0), dmL).rgb;
      vec3 cU = sampleSceneRaw(clamp(vUv - vec2(0.0, texel.y), 0.0, 1.0), dmU).rgb;
      vec3 cD = sampleSceneRaw(clamp(vUv + vec2(0.0, texel.y), 0.0, 1.0), dmD).rgb;
      bool og;
      vec3 nLab = 0.25 * (
        linearRgbToOklab(srgbToLinear(gradeSrgbPixel(cR, dmR, og))) +
        linearRgbToOklab(srgbToLinear(gradeSrgbPixel(cL, dmL, og))) +
        linearRgbToOklab(srgbToLinear(gradeSrgbPixel(cU, dmU, og))) +
        linearRgbToOklab(srgbToLinear(gradeSrgbPixel(cD, dmD, og)))
      );
      float localContrast = length(lab - nLab);
      float chroma = length(lab.yz);
      float sal = clamp(chroma * 2.8 + localContrast * 1.6, 0.0, 1.0);
      displaySrgb = mix(displaySrgb * 0.25, heatmapColor(sal), 0.85);
    }
  }

  // CVD / Low-End Display Proofing
  if (uCvdMode != 0) {
    vec3 lin = srgbToLinear(displaySrgb);
    vec3 simLin = applyCvdLinear(lin);
    displaySrgb = clamp(linearToSrgb(simLin), 0.0, 1.0);
  }

  // Composite against neutral studio matte for transparent pixels
  vec3 finalRgb = mix(uMatteColor, displaySrgb, clamp(raw.a, 0.0, 1.0));

  // Game Art Live Silhouette Halo Points (green / amber / red)
  if (uHaloCount > 0) {
    float aspect = uCanvasSize.x / max(1.0, uCanvasSize.y);
    for (int i = 0; i < 64; i++) {
      if (i >= uHaloCount) break;
      vec4 hp = uHaloPoints[i];
      vec2 d = (vUv - hp.xy) * vec2(aspect, 1.0);
      float dist = length(d);
      float rad = max(0.004, hp.w);
      if (dist < rad * 1.8) {
        vec3 haloCol = hp.z < 0.5
          ? vec3(0.13, 0.77, 0.37)
          : (hp.z < 1.5 ? vec3(0.96, 0.62, 0.05) : vec3(0.94, 0.27, 0.27));
        float ring = smoothstep(rad * 1.4, rad * 0.5, dist);
        finalRgb = mix(finalRgb, haloCol, ring * 0.85);
      }
    }
  }

  // Subtle wiper divider line
  if (uSplitMode != 0 && uFlashOriginal == 0 && wiperEdge < 0.0022) {
    finalRgb = vec3(0.95, 0.96, 0.98);
  }

  outColor = vec4(finalRgb, 1.0);
}
`;
