/**
 * @packageDocumentation
 * `@chromalint/color-core` — Pure TypeScript perceptual OKLab/OKLCH color science
 * and diagnostic algorithms for 2D character & game art color triage.
 *
 * Zero UI / zero DOM runtime dependencies. Identical execution across Web Workers,
 * Node.js CLI, and browser runtimes.
 */

export {
  type Rgb,
  type Oklab,
  type Oklch,
  type OklabField,
  CMAX_L_STEPS,
  CMAX_H_STEPS,
  srgbToLinear,
  linearToSrgb,
  clamp01,
  wrapAngleDeg,
  angleDiffDeg,
  absAngleDiffDeg,
  linearRgbToOklab,
  oklabToLinearRgb,
  srgbToOklab,
  oklabToSrgb,
  oklabToOklch,
  oklchToOklab,
  deltaEOK,
  isOklabInGamut,
  gamutClipPreserveL,
  getCmax,
  getRelativeChroma,
  rgbaToOklabField,
  oklabFieldToRgba,
} from './oklab.js';

export {
  type CvdMode,
  getCvdMatrix,
  simulateCvdLinearRgb,
  simulateCvdRgb,
  simulateCvdOklab,
  deltaEOKCvd,
  simulateCvdRgba,
} from './cvd.js';

export {
  type ValueBandAreas,
  type ContourMergeHotspot,
  type ValueAnalysisOptions,
  type ValueGroupingResult,
  type ContourMergeResult,
  type ValueAnalysisResult,
  smoothstep,
  analyzeValueGrouping,
  analyzeContourMerging,
  analyzeValueAndContours,
} from './value.js';

export {
  type SaliencyHotspot,
  type SaliencyOptions,
  type SaliencyResult,
  analyzeSaliency,
} from './saliency.js';

export {
  type ColorCluster,
  type ClusteringOptions,
  type ClusteringResult,
  analyzeColorBalance,
} from './clustering.js';

export {
  type ShadowTileMetric,
  type ShadowAnalysisOptions,
  type ShadowAnalysisResult,
  analyzeShadows,
} from './shadows.js';

export {
  type HarmonyType,
  type Point2D,
  type HarmonyCandidate,
  type GamutAnalysisOptions,
  type GamutAnalysisResult,
  GAMUT_HUE_BINS,
  GAMUT_CHROMA_RINGS,
  computeConvexHull2D,
  computePolygonArea2D,
  getSrgbMaxAbHull,
  analyzeGamutAndHarmony,
} from './gamut.js';

export {
  type RgbaBufferInput,
  type SpritePlacement,
  type SilhouetteRiskLevel,
  type SilhouetteRiskPoint,
  type SilhouetteOptions,
  type SilhouetteSeparationResult,
  analyzeSilhouetteSeparation,
} from './silhouette.js';

export {
  type RgbaImage,
  resizeRgba,
  downsampleRgba,
} from './resize.js';
