import {
  clamp01,
  computeConvexHull2D,
  computePolygonArea2D,
  getCmax,
  getSrgbMaxAbHull,
  oklabToSrgb,
  srgbToOklab,
} from '@chromalint/color-core';

export interface OklabCloudSample {
  /** Normalized X coordinate [0..1] in source artwork (used for split-wiper transition) */
  nx: number;
  /** Base OKLab coordinates */
  L: number;
  a: number;
  b: number;
  /** Optional repaired OKLab coordinates (Lens 01 right of wiper) */
  fixL?: number;
  fixA?: number;
  fixB?: number;
  /** Preformatted RGB channel values [0..255] */
  r: number;
  g: number;
  bRgb: number;
  fixR?: number;
  fixG?: number;
  fixB_rgb?: number;
  /** Emphasized sample (e.g. foreground hero sprite pixels in Game Art lens) */
  emphasized?: boolean;
  /** Runtime spring blend [0 = raw, 1 = fix] */
  blend: number;
}

export type SolidSamplePoint = OklabCloudSample;

export interface CursorOklabProbe {
  L: number;
  a: number;
  b: number;
  cssColor: string;
}

export interface OklabSolid3DOptions {
  /** Recessed background fill hex (default '#242422' for Hero, '#2B2B2B' for ISO 3664 Studio) */
  backgroundHex?: string;
  /** Inner radial bench vignette color */
  vignetteInner?: string;
  /** Outer radial bench vignette color */
  vignetteOuter?: string;
  /** Corner framing tick stroke color */
  cornerTickColor?: string;
  /** Initial auto-orbit state (default true) */
  initialAutoOrbit?: boolean;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface ProjectedPoint {
  sx: number;
  sy: number;
  z: number;
  scale: number;
}

interface WireSegment {
  p0: Vec3;
  p1: Vec3;
  color: string;
  alpha: number;
  width: number;
  dashed?: boolean;
}

interface CuspMarker {
  label: string;
  pos: Vec3;
  color: string;
  isPole?: boolean;
}

let cachedSrgbMaxArea: number | null = null;

function getSrgbMaxHullArea(): number {
  if (cachedSrgbMaxArea === null) {
    cachedSrgbMaxArea = getSrgbMaxAbHull().area;
  }
  return cachedSrgbMaxArea;
}

/**
 * Convert OKLab (L, a, b) to balanced 3D sculptural space centered at (0, 0, 0).
 * L spans [0, 1] -> Y spans [-0.54, +0.54]; a,b scaled by 1.68 for harmonious sRGB diamond aspect.
 */
function oklabToVec3(L: number, a: number, b: number): Vec3 {
  return {
    x: a * 1.68,
    y: (L - 0.5) * 1.08,
    z: b * 1.68,
  };
}

/**
 * Fast (< 3ms) deterministic stratified sampler converting any RGBA buffer (PNG/PSD/graded)
 * into an OKLab 3D pixel cloud, skipping transparent pixels (`alpha < 128`) and optionally
 * running an arbitrary live grading transform `gradeFn(r, g, b) => [r, g, b]`.
 */
export function sampleImageBufferToOklabCloud(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  maxPoints = 450,
  gradeFn?: (r: number, g: number, b: number) => [number, number, number],
  emphasized = false,
): SolidSamplePoint[] {
  if (width <= 0 || height <= 0 || maxPoints <= 0 || rgba.length < width * height * 4) {
    return [];
  }

  // Oversample stratified grid so sprites with transparent margins still yield a dense cloud
  const targetCells = Math.max(maxPoints * 3, 1200);
  const aspect = width / Math.max(1, height);
  const cols = Math.min(width, Math.max(12, Math.round(Math.sqrt(targetCells * aspect))));
  const rows = Math.min(height, Math.max(12, Math.round(targetCells / cols)));

  const candidateOffsets: number[] = [];
  const candidatePx: number[] = [];

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      // Deterministic sub-cell jitter (golden-ratio hash) to eliminate regular moire patterns
      const h = ((gx * 73 + gy * 151) * 0.6180339887) % 1;
      const jx = 0.2 + h * 0.6;
      const jy = 0.2 + (((gx * 37 + gy * 97) * 0.381966) % 1) * 0.6;
      const px = Math.min(width - 1, Math.floor(((gx + jx) / cols) * width));
      const py = Math.min(height - 1, Math.floor(((gy + jy) / rows) * height));
      const idx = (py * width + px) * 4;
      const alpha = rgba[idx + 3] ?? 0;
      if (alpha < 128) continue;

      candidateOffsets.push(idx);
      candidatePx.push(px);
    }
  }

  const totalCandidates = candidateOffsets.length;
  if (totalCandidates === 0) return [];

  const count = Math.min(maxPoints, totalCandidates);
  const step = totalCandidates / count;
  const invMaxW = 1 / Math.max(1, width - 1);
  const samples: SolidSamplePoint[] = new Array(count);

  for (let i = 0; i < count; i++) {
    const ci = Math.floor(i * step);
    const idx = candidateOffsets[ci]!;
    const px = candidatePx[ci]!;

    let r = rgba[idx]! / 255;
    let g = rgba[idx + 1]! / 255;
    let b = rgba[idx + 2]! / 255;

    if (gradeFn) {
      const graded = gradeFn(r, g, b);
      r = clamp01(graded[0]);
      g = clamp01(graded[1]);
      b = clamp01(graded[2]);
    }

    const lab = srgbToOklab(r, g, b);
    samples[i] = {
      nx: px * invMaxW,
      L: lab.L,
      a: lab.a,
      b: lab.b,
      r: Math.round(r * 255),
      g: Math.round(g * 255),
      bRgb: Math.round(b * 255),
      emphasized,
      blend: 0,
    };
  }

  return samples;
}

/**
 * Compute live sRGB chromaticity gamut area coverage percentage [0..100]
 * directly from a sampled 3D OKLab cloud using the exact `@chromalint/color-core` hull math.
 */
export function computeCloudGamutCoveragePercent(samples: readonly SolidSamplePoint[]): number {
  if (samples.length < 3) return 0;
  const maxArea = getSrgbMaxHullArea();
  if (maxArea <= 1e-9) return 0;

  const hull = computeConvexHull2D(samples);
  const area = computePolygonArea2D(hull);
  return Math.round(clamp01(area / maxArea) * 100);
}

/**
 * Deterministic stratified sampling of ~450 representative pixels from an ImageData buffer
 * (with optional paired repaired ImageData for real-time wiper morphing in 3D OKLab space).
 */
export function sampleOklabCloudFromImageData(
  raw: ImageData,
  fix?: ImageData,
  maxSamples = 450,
): OklabCloudSample[] {
  const { width, height, data } = raw;
  const cols = Math.max(12, Math.round(Math.sqrt(maxSamples * (width / Math.max(1, height)))));
  const rows = Math.max(12, Math.round(maxSamples / cols));
  const samples: OklabCloudSample[] = [];

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      // Deterministic sub-cell jitter (golden-ratio hash) to eliminate regular moire patterns
      const h = ((gx * 73 + gy * 151) * 0.6180339887) % 1;
      const jx = 0.2 + h * 0.6;
      const jy = 0.2 + (((gx * 37 + gy * 97) * 0.381966) % 1) * 0.6;
      const px = Math.min(width - 1, Math.floor(((gx + jx) / cols) * width));
      const py = Math.min(height - 1, Math.floor(((gy + jy) / rows) * height));
      const idx = (py * width + px) * 4;
      const alpha = data[idx + 3] ?? 255;
      if (alpha < 40) continue;

      const r = data[idx]!;
      const g = data[idx + 1]!;
      const bRgb = data[idx + 2]!;
      const lab = srgbToOklab(r / 255, g / 255, bRgb / 255);

      const item: OklabCloudSample = {
        nx: px / Math.max(1, width - 1),
        L: lab.L,
        a: lab.a,
        b: lab.b,
        r,
        g,
        bRgb,
        blend: 0,
      };

      if (fix && fix.data.length === data.length) {
        const fr = fix.data[idx]!;
        const fg = fix.data[idx + 1]!;
        const fb = fix.data[idx + 2]!;
        const flab = srgbToOklab(fr / 255, fg / 255, fb / 255);
        item.fixL = flab.L;
        item.fixA = flab.a;
        item.fixB = flab.b;
        item.fixR = fr;
        item.fixG = fg;
        item.fixB_rgb = fb;
      }

      samples.push(item);
      if (samples.length >= maxSamples) return samples;
    }
  }

  return samples;
}

/**
 * Sample a combined dual-layer 3D OKLab cloud for Game Art Stage:
 * ~310 background environment samples + ~140 emphasized hero sprite samples.
 */
export function sampleDualLayerOklabCloud(
  bg: ImageData,
  hero: ImageData,
  totalSamples = 450,
): OklabCloudSample[] {
  const heroTarget = Math.round(totalSamples * 0.32);
  const bgTarget = totalSamples - heroTarget;

  const bgSamples = sampleOklabCloudFromImageData(bg, undefined, bgTarget);

  // Sample only opaque pixels from transparent hero sprite
  const heroSamples: OklabCloudSample[] = [];
  const { width, height, data } = hero;
  const cols = 22;
  const rows = 28;
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const px = Math.min(width - 1, Math.floor(((gx + 0.5) / cols) * width));
      const py = Math.min(height - 1, Math.floor(((gy + 0.5) / rows) * height));
      const idx = (py * width + px) * 4;
      const alpha = data[idx + 3] ?? 0;
      if (alpha < 140) continue;

      const r = data[idx]!;
      const g = data[idx + 1]!;
      const bRgb = data[idx + 2]!;
      const lab = srgbToOklab(r / 255, g / 255, bRgb / 255);
      heroSamples.push({
        nx: 0.5,
        L: lab.L,
        a: lab.a,
        b: lab.b,
        r,
        g,
        bRgb,
        emphasized: true,
        blend: 0,
      });
    }
  }

  // Uniformly downsample heroSamples to heroTarget if more opaque pixels matched
  const trimmedHero: OklabCloudSample[] = [];
  if (heroSamples.length <= heroTarget) {
    trimmedHero.push(...heroSamples);
  } else {
    const step = heroSamples.length / heroTarget;
    for (let i = 0; i < heroTarget; i++) {
      trimmedHero.push(heroSamples[Math.floor(i * step)]!);
    }
  }

  return [...bgSamples, ...trimmedHero];
}

const DEFAULT_YAW = 0.62;
const DEFAULT_PITCH = 0.34;

/**
 * Pure Canvas2D 60fps Interactive 3D OKLab Gamut Solid & Live Pixel Cloud Visualizer.
 * Zero external 3D dependencies — exact mathematical projection of the sRGB gamut hull in OKLab (L, a, b).
 */
export class OklabSolid3D {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly reducedMotion: boolean;
  private readonly backgroundHex: string;
  private readonly vignetteInner: string;
  private readonly vignetteOuter: string;
  private readonly cornerTickColor: string;

  private readonly wireSegments: WireSegment[] = [];
  private readonly cuspMarkers: CuspMarker[] = [];

  private cloud: OklabCloudSample[] = [];
  private splitX = 0.52;
  private cursorProbe: CursorOklabProbe | null = null;

  // Camera spherical coordinates
  private yaw = DEFAULT_YAW;
  private pitch = DEFAULT_PITCH;
  private targetYaw = DEFAULT_YAW;
  private targetPitch = DEFAULT_PITCH;
  private autoOrbit: boolean;
  private dragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pauseAutoUntil = 0;
  private lastFrameTs = 0;

  private readonly handlePointerDown: (ev: PointerEvent) => void;
  private readonly handlePointerMove: (ev: PointerEvent) => void;
  private readonly handlePointerRelease: (ev: PointerEvent) => void;

  constructor(canvas: HTMLCanvasElement, options?: OklabSolid3DOptions) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('3D OKLab solid 2D context unavailable');
    this.ctx = ctx;
    this.reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.backgroundHex = options?.backgroundHex ?? '#242422';
    this.vignetteInner = options?.vignetteInner ?? 'rgba(58, 58, 56, 0.36)';
    this.vignetteOuter = options?.vignetteOuter ?? 'rgba(30, 30, 28, 0)';
    this.cornerTickColor = options?.cornerTickColor ?? 'rgba(228, 226, 220, 0.14)';
    this.autoOrbit = options?.initialAutoOrbit ?? true;

    this.handlePointerDown = (ev: PointerEvent) => {
      this.dragging = true;
      this.lastPointerX = ev.clientX;
      this.lastPointerY = ev.clientY;
      this.canvas.style.cursor = 'grabbing';
      try {
        this.canvas.setPointerCapture(ev.pointerId);
      } catch {
        // ignore synthetic events without active pointer
      }
    };

    this.handlePointerMove = (ev: PointerEvent) => {
      if (!this.dragging) return;
      const dx = ev.clientX - this.lastPointerX;
      const dy = ev.clientY - this.lastPointerY;
      this.lastPointerX = ev.clientX;
      this.lastPointerY = ev.clientY;

      this.targetYaw += dx * 0.011;
      this.targetPitch = Math.max(-1.05, Math.min(1.05, this.targetPitch + dy * 0.009));
      this.pauseAutoUntil = performance.now() + 2200;
    };

    this.handlePointerRelease = (ev: PointerEvent) => {
      if (!this.dragging) return;
      this.dragging = false;
      this.canvas.style.cursor = 'grab';
      this.pauseAutoUntil = performance.now() + 1800;
      try {
        this.canvas.releasePointerCapture(ev.pointerId);
      } catch {
        // ignore if not captured
      }
    };

    this.buildGamutHullGeometry();
    this.bindOrbitEvents();
  }

  public setCloud(samples: OklabCloudSample[], initialSplitX = 0.52): void {
    this.cloud = samples;
    this.splitX = initialSplitX;
    for (const s of this.cloud) {
      s.blend = s.fixL !== undefined && s.nx >= initialSplitX ? 1 : 0;
    }
  }

  public setSplitRatio(wiperX: number): void {
    this.splitX = clamp01(wiperX);
  }

  public setCursorProbe(probe: CursorOklabProbe | null): void {
    this.cursorProbe = probe;
  }

  public setAutoOrbit(enabled: boolean): void {
    this.autoOrbit = enabled;
    if (enabled) {
      this.pauseAutoUntil = 0;
    }
  }

  public isAutoOrbit(): boolean {
    return this.autoOrbit;
  }

  public resetCamera(): void {
    this.targetYaw = DEFAULT_YAW;
    this.targetPitch = DEFAULT_PITCH;
    this.pauseAutoUntil = 0;
  }

  public getSampleCount(): number {
    return this.cloud.length;
  }

  public destroy(): void {
    const el = this.canvas;
    el.removeEventListener('pointerdown', this.handlePointerDown);
    el.removeEventListener('pointermove', this.handlePointerMove);
    el.removeEventListener('pointerup', this.handlePointerRelease);
    el.removeEventListener('pointercancel', this.handlePointerRelease);
  }

  /**
   * Build the exact mathematical 3D sRGB gamut wireframe hull in OKLab:
   * - Vertical neutral L axis (0.0 -> 1.0)
   * - Horizontal chromaticity boundary slices at L = 0.35, 0.55, 0.75 (via getCmax)
   * - All 12 true sRGB cube edges mapped through srgbToOklab (6 primary/secondary cusps)
   * - Subtle meridian ribs connecting Black/White poles to secondary/primary cusps
   */
  private buildGamutHullGeometry(): void {
    // 1. Vertical Neutral L Axis (L = 0 -> L = 1)
    const axisSteps = 12;
    for (let i = 0; i < axisSteps; i++) {
      const l0 = i / axisSteps;
      const l1 = (i + 1) / axisSteps;
      const lum = Math.round(clamp01((l0 + l1) * 0.5) * 210 + 35);
      this.wireSegments.push({
        p0: oklabToVec3(l0, 0, 0),
        p1: oklabToVec3(l1, 0, 0),
        color: `rgb(${lum},${lum},${lum})`,
        alpha: 0.42,
        width: 1.05,
        dashed: true,
      });
    }

    // Orthogonal a & b reference hairlines at mid-lightness L = 0.50
    this.wireSegments.push(
      {
        p0: oklabToVec3(0.5, -0.24, 0),
        p1: oklabToVec3(0.5, 0.24, 0),
        color: '#9E9B93',
        alpha: 0.16,
        width: 0.8,
      },
      {
        p0: oklabToVec3(0.5, 0, -0.24),
        p1: oklabToVec3(0.5, 0, 0.24),
        color: '#9E9B93',
        alpha: 0.16,
        width: 0.8,
      },
    );

    // 2. Exact Horizontal Chromaticity Slices at L = 0.35, 0.55, 0.75
    const ringLevels = [0.35, 0.55, 0.75];
    const hueSteps = 48;
    for (const L of ringLevels) {
      let prevVec: Vec3 | null = null;
      let firstVec: Vec3 | null = null;
      for (let i = 0; i <= hueSteps; i++) {
        const hDeg = (i % hueSteps) * (360 / hueSteps);
        const rad = (hDeg * Math.PI) / 180;
        const cMax = getCmax(L, hDeg);
        const a = cMax * Math.cos(rad);
        const b = cMax * Math.sin(rad);
        const vec = oklabToVec3(L, a, b);

        if (i === 0) {
          firstVec = vec;
        }
        if (prevVec) {
          const rgb = oklabToSrgb(L, a, b, true);
          const rr = Math.round(clamp01(rgb.r) * 255);
          const gg = Math.round(clamp01(rgb.g) * 255);
          const bb = Math.round(clamp01(rgb.b) * 255);
          this.wireSegments.push({
            p0: prevVec,
            p1: i === hueSteps && firstVec ? firstVec : vec,
            color: `rgb(${rr},${gg},${bb})`,
            alpha: L === 0.55 ? 0.42 : 0.28,
            width: L === 0.55 ? 1.1 : 0.85,
          });
        }
        prevVec = vec;
      }
    }

    // 3. Exact 12 Edges of the sRGB Gamut Cube transformed into OKLab
    const corners: Record<string, [number, number, number]> = {
      K: [0, 0, 0],
      W: [1, 1, 1],
      R: [1, 0, 0],
      Y: [1, 1, 0],
      G: [0, 1, 0],
      C: [0, 1, 1],
      B: [0, 0, 1],
      M: [1, 0, 1],
    };

    const addSubdividedRgbEdge = (
      fromKey: string,
      toKey: string,
      steps: number,
      alpha: number,
      width: number,
    ) => {
      const c0 = corners[fromKey]!;
      const c1 = corners[toKey]!;
      let prev: Vec3 | null = null;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const r = c0[0] + (c1[0] - c0[0]) * t;
        const g = c0[1] + (c1[1] - c0[1]) * t;
        const b = c0[2] + (c1[2] - c0[2]) * t;
        const lab = srgbToOklab(r, g, b);
        const vec = oklabToVec3(lab.L, lab.a, lab.b);
        if (prev) {
          const mr = Math.round((c0[0] + (c1[0] - c0[0]) * (t - 0.5 / steps)) * 255);
          const mg = Math.round((c0[1] + (c1[1] - c0[1]) * (t - 0.5 / steps)) * 255);
          const mb = Math.round((c0[2] + (c1[2] - c0[2]) * (t - 0.5 / steps)) * 255);
          // Lift very dark pole strokes slightly so they stay legible on #2B2B2B darkroom matte
          const lift = 36;
          this.wireSegments.push({
            p0: prev,
            p1: vec,
            color: `rgb(${Math.min(255, Math.max(lift, mr))},${Math.min(255, Math.max(lift, mg))},${Math.min(255, Math.max(lift, mb))})`,
            alpha,
            width,
          });
        }
        prev = vec;
      }
    };

    // Chromatic Cusp Equator (R -> Y -> G -> C -> B -> M -> R)
    const equator: Array<[string, string]> = [
      ['R', 'Y'],
      ['Y', 'G'],
      ['G', 'C'],
      ['C', 'B'],
      ['B', 'M'],
      ['M', 'R'],
    ];
    for (const [a, b] of equator) {
      addSubdividedRgbEdge(a, b, 12, 0.72, 1.35);
    }

    // Primary Black-Pole Ridges & Secondary White-Pole Ridges (true sRGB cube edges)
    for (const k of ['R', 'G', 'B']) {
      addSubdividedRgbEdge('K', k, 10, 0.54, 1.15);
      addSubdividedRgbEdge('W', k, 10, 0.18, 0.75); // subtle architectural facet rib
    }
    for (const k of ['Y', 'C', 'M']) {
      addSubdividedRgbEdge('W', k, 10, 0.54, 1.15);
      addSubdividedRgbEdge('K', k, 10, 0.18, 0.75); // subtle architectural facet rib
    }

    // 4. Primary/Secondary Cusp Markers + Black/White Poles
    const markerDefs: Array<{ key: string; label: string; color: string; isPole?: boolean }> = [
      { key: 'R', label: 'R', color: '#EA5D47' },
      { key: 'Y', label: 'Y', color: '#E8CC58' },
      { key: 'G', label: 'G', color: '#58C47E' },
      { key: 'C', label: 'C', color: '#5AC4D4' },
      { key: 'B', label: 'B', color: '#6380F2' },
      { key: 'M', label: 'M', color: '#D86BC8' },
      { key: 'W', label: 'L 1.0', color: '#D8D8D8', isPole: true },
      { key: 'K', label: 'L 0.0', color: '#8F8C84', isPole: true },
    ];
    for (const def of markerDefs) {
      const [r, g, b] = corners[def.key]!;
      const lab = srgbToOklab(r, g, b);
      this.cuspMarkers.push({
        label: def.label,
        pos: oklabToVec3(lab.L, lab.a, lab.b),
        color: def.color,
        isPole: def.isPole,
      });
    }
  }

  private bindOrbitEvents(): void {
    const el = this.canvas;
    el.style.cursor = 'grab';
    el.addEventListener('pointerdown', this.handlePointerDown);
    el.addEventListener('pointermove', this.handlePointerMove);
    el.addEventListener('pointerup', this.handlePointerRelease);
    el.addEventListener('pointercancel', this.handlePointerRelease);
  }

  private project(
    v: Vec3,
    cosY: number,
    sinY: number,
    cosP: number,
    sinP: number,
    cx: number,
    cy: number,
    radius: number,
  ): ProjectedPoint {
    const x1 = v.x * cosY - v.z * sinY;
    const z1 = v.x * sinY + v.z * cosY;
    const y2 = v.y * cosP - z1 * sinP;
    const z2 = v.y * sinP + z1 * cosP;

    const camDist = 2.85;
    const persp = camDist / Math.max(0.6, camDist - z2);
    return {
      sx: cx + x1 * radius * persp,
      sy: cy - y2 * radius * persp,
      z: z2,
      scale: persp,
    };
  }

  /**
   * Render one frame of the 3D OKLab Gamut Solid + Live Artwork Cloud.
   * Called from a rAF loop at 60fps.
   */
  public render(ts: number): void {
    const dt = this.lastFrameTs > 0 ? Math.min(0.05, (ts - this.lastFrameTs) * 0.001) : 0.016;
    this.lastFrameTs = ts;

    // Gentle dignified auto-orbit unless paused, dragging, or prefers-reduced-motion
    if (!this.dragging && this.autoOrbit && !this.reducedMotion && ts > this.pauseAutoUntil) {
      this.targetYaw += dt * 0.24;
    }

    const damping = this.reducedMotion ? 1 : 0.16;
    this.yaw += (this.targetYaw - this.yaw) * damping;
    this.pitch += (this.targetPitch - this.pitch) * damping;

    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(160, Math.round(rect.width * dpr));
    const targetH = Math.max(160, Math.round(rect.height * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = rect.height;

    // Calibrated ISO 3664 recessed darkroom cavity
    ctx.fillStyle = this.backgroundHex;
    ctx.fillRect(0, 0, w, h);

    // Subtle radial optical bench vignette
    const cx = w * 0.5;
    const cy = h * 0.51;
    const minDim = Math.min(w, h);
    const bgGrad = ctx.createRadialGradient(cx, cy, minDim * 0.06, cx, cy, minDim * 0.62);
    bgGrad.addColorStop(0, this.vignetteInner);
    bgGrad.addColorStop(1, this.vignetteOuter);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Precision darkroom framing corner ticks
    ctx.strokeStyle = this.cornerTickColor;
    ctx.lineWidth = 1;
    const m = 10;
    const tLen = 7;
    ctx.beginPath();
    ctx.moveTo(m, m + tLen);
    ctx.lineTo(m, m);
    ctx.lineTo(m + tLen, m);
    ctx.moveTo(w - m - tLen, m);
    ctx.lineTo(w - m, m);
    ctx.lineTo(w - m, m + tLen);
    ctx.moveTo(m, h - m - tLen);
    ctx.lineTo(m, h - m);
    ctx.lineTo(m + tLen, h - m);
    ctx.moveTo(w - m - tLen, h - m);
    ctx.lineTo(w - m, h - m);
    ctx.lineTo(w - m, h - m - tLen);
    ctx.stroke();

    const radius = minDim * 0.66;
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const cosP = Math.cos(this.pitch);
    const sinP = Math.sin(this.pitch);

    // Project wireframe segments and split into back / front by average Z
    const projectedSegs: Array<{
      p0: ProjectedPoint;
      p1: ProjectedPoint;
      z: number;
      seg: WireSegment;
    }> = [];

    for (const seg of this.wireSegments) {
      const p0 = this.project(seg.p0, cosY, sinY, cosP, sinP, cx, cy, radius);
      const p1 = this.project(seg.p1, cosY, sinY, cosP, sinP, cx, cy, radius);
      projectedSegs.push({ p0, p1, z: (p0.z + p1.z) * 0.5, seg });
    }
    projectedSegs.sort((a, b) => a.z - b.z);

    const drawSegment = (item: (typeof projectedSegs)[number]) => {
      const depthCue = clamp01((item.z + 0.72) / 1.44);
      const alpha = item.seg.alpha * (0.34 + depthCue * 0.78);
      ctx.save();
      ctx.globalAlpha = clamp01(alpha);
      ctx.strokeStyle = item.seg.color;
      ctx.lineWidth = item.seg.width * (0.72 + depthCue * 0.35);
      if (item.seg.dashed) {
        ctx.setLineDash([2.5, 3]);
      }
      ctx.beginPath();
      ctx.moveTo(item.p0.sx, item.p0.sy);
      ctx.lineTo(item.p1.sx, item.p1.sy);
      ctx.stroke();
      ctx.restore();
    };

    // Pass 1: Back-hemisphere wireframe hull
    for (const item of projectedSegs) {
      if (item.z < 0) drawSegment(item);
    }

    // Pass 2: Depth-sorted Live Artwork OKLab Pixel Cloud
    const cloudSmooth = this.reducedMotion ? 1 : 0.2;
    const projectedCloud: Array<{
      sx: number;
      sy: number;
      z: number;
      scale: number;
      r: number;
      g: number;
      b: number;
      emphasized: boolean;
    }> = [];

    for (const s of this.cloud) {
      const hasFix = s.fixL !== undefined && s.fixA !== undefined && s.fixB !== undefined;
      if (hasFix) {
        const target = s.nx >= this.splitX ? 1 : 0;
        s.blend += (target - s.blend) * cloudSmooth;
      }

      const t = hasFix ? s.blend : 0;
      const L = hasFix ? s.L + (s.fixL! - s.L) * t : s.L;
      const a = hasFix ? s.a + (s.fixA! - s.a) * t : s.a;
      const b = hasFix ? s.b + (s.fixB! - s.b) * t : s.b;

      const r = hasFix ? Math.round(s.r + (s.fixR! - s.r) * t) : s.r;
      const g = hasFix ? Math.round(s.g + (s.fixG! - s.g) * t) : s.g;
      const bb = hasFix ? Math.round(s.bRgb + (s.fixB_rgb! - s.bRgb) * t) : s.bRgb;

      const p = this.project(oklabToVec3(L, a, b), cosY, sinY, cosP, sinP, cx, cy, radius);
      projectedCloud.push({
        sx: p.sx,
        sy: p.sy,
        z: p.z,
        scale: p.scale,
        r,
        g,
        b: bb,
        emphasized: Boolean(s.emphasized),
      });
    }

    projectedCloud.sort((a, b) => a.z - b.z);

    for (const pt of projectedCloud) {
      const depthCue = clamp01((pt.z + 0.65) / 1.3);
      const rad = (pt.emphasized ? 2.45 : 1.75) * (0.72 + depthCue * 0.56) * pt.scale;
      const alpha = (pt.emphasized ? 0.58 : 0.44) + depthCue * 0.52;

      ctx.globalAlpha = clamp01(alpha);
      ctx.fillStyle = `rgb(${pt.r},${pt.g},${pt.b})`;
      ctx.beginPath();
      ctx.arc(pt.sx, pt.sy, rad, 0, Math.PI * 2);
      ctx.fill();

      if (pt.emphasized && depthCue > 0.45) {
        ctx.strokeStyle = 'rgba(216, 216, 216, 0.38)';
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // Pass 3: Front-hemisphere wireframe hull (gives crisp crystalline enclosure)
    for (const item of projectedSegs) {
      if (item.z >= 0) drawSegment(item);
    }

    // Pass 4: Cusp & Pole Vertex Markers (R, Y, G, C, B, M, L 1.0, L 0.0)
    ctx.font = '600 9px "JetBrains Mono", monospace';
    ctx.textBaseline = 'middle';
    for (const marker of this.cuspMarkers) {
      const p = this.project(marker.pos, cosY, sinY, cosP, sinP, cx, cy, radius);
      const depthCue = clamp01((p.z + 0.7) / 1.4);
      ctx.save();
      ctx.globalAlpha = marker.isPole ? 0.85 : 0.42 + depthCue * 0.58;

      ctx.fillStyle = marker.color;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, marker.isPole ? 2.6 : 3.0, 0, Math.PI * 2);
      ctx.fill();

      if (marker.isPole) {
        ctx.fillStyle = '#B8B5AC';
        ctx.textAlign = 'left';
        ctx.fillText(marker.label, p.sx + 6, p.sy);
      } else {
        const dx = p.sx - cx;
        const dy = p.sy - cy;
        const len = Math.max(1, Math.hypot(dx, dy));
        const lx = p.sx + (dx / len) * 10;
        const ly = p.sy + (dy / len) * 10;
        ctx.fillStyle = marker.color;
        ctx.textAlign = 'center';
        ctx.fillText(marker.label, lx, ly);
      }
      ctx.restore();
    }

    // Pass 5: Live Cursor OKLCH Eyedropper Probe Reticle inside 3D Solid
    if (this.cursorProbe) {
      const pv = oklabToVec3(this.cursorProbe.L, this.cursorProbe.a, this.cursorProbe.b);
      const pp = this.project(pv, cosY, sinY, cosP, sinP, cx, cy, radius);
      ctx.save();
      // Drop line to neutral L axis at same lightness so user reads Chroma radius directly
      const axisPt = this.project(
        oklabToVec3(this.cursorProbe.L, 0, 0),
        cosY,
        sinY,
        cosP,
        sinP,
        cx,
        cy,
        radius,
      );
      ctx.strokeStyle = 'rgba(200, 67, 42, 0.72)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(axisPt.sx, axisPt.sy);
      ctx.lineTo(pp.sx, pp.sy);
      ctx.stroke();
      ctx.setLineDash([]);

      // Outer vermilion optical ring
      ctx.beginPath();
      ctx.arc(pp.sx, pp.sy, 7.5, 0, Math.PI * 2);
      ctx.strokeStyle = '#C8432A';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Inner live sampled swatch dot
      ctx.beginPath();
      ctx.arc(pp.sx, pp.sy, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = this.cursorProbe.cssColor;
      ctx.fill();
      ctx.strokeStyle = '#D8D8D8';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }
}
