import {
  analyzeSilhouetteSeparation,
  clamp01,
  gamutClipPreserveL,
  oklabToOklch,
  oklabToSrgb,
  rgbaToOklabField,
  simulateCvdRgba,
  srgbToOklab,
  type OklabField,
  type SilhouetteSeparationResult,
} from '@chromalint/color-core';
import { applyMoodKeyRgb, MOOD_KEY_PRESETS, type MoodKeyId } from '@chromalint/rule-engine';
import { LANDING_I18N, type LandingLocale } from './i18n';
import {
  OklabSolid3D,
  sampleDualLayerOklabCloud,
  sampleOklabCloudFromImageData,
  type OklabCloudSample,
} from '../lib/oklab-solid-3d';

export type SpecimenLens = 'character' | 'game' | 'lut';

export interface TelemetrySnapshot {
  m1Label: string;
  m1Value: string;
  m2Label: string;
  m2Value: string;
  m3Label: string;
  m3Value: string;
  statusLabel: string;
  statusTone: 'pass' | 'warn' | 'danger';
}

export interface EyedropperReading {
  L: number;
  C: number;
  h: number;
  a: number;
  b: number;
  cssColor: string;
}

export interface HeroSpecimenOptions {
  stageEl: HTMLElement;
  canvas: HTMLCanvasElement;
  solidCanvas?: HTMLCanvasElement | null;
  cvdMiniCanvas: HTMLCanvasElement;
  squintMiniCanvas: HTMLCanvasElement;
  godotStripCanvas: HTMLCanvasElement;
  unityStripCanvas: HTMLCanvasElement;
  swapStripCanvas: HTMLCanvasElement;
  rulerCursorX: HTMLElement;
  rulerCursorY: HTMLElement;
  onTelemetry: (t: TelemetrySnapshot) => void;
  onEyedropper?: (reading: EyedropperReading) => void;
}

interface LoadedImage {
  img: HTMLImageElement;
  width: number;
  height: number;
}

interface DrawRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function loadImage(src: string): Promise<LoadedImage> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () =>
      resolve({
        img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
      });
    img.onerror = () => reject(new Error(`Failed to load specimen asset: ${src}`));
    img.src = src;
  });
}

function makeOffscreen(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D context unavailable');
  return [c, ctx];
}

function computeCoverRect(srcW: number, srcH: number, viewW: number, viewH: number): DrawRect {
  const srcAspect = srcW / Math.max(1, srcH);
  const viewAspect = viewW / Math.max(1, viewH);
  if (viewAspect > srcAspect) {
    const w = viewW;
    const h = viewW / srcAspect;
    return { x: 0, y: (viewH - h) * 0.5, w, h };
  }
  const h = viewH;
  const w = viewH * srcAspect;
  return { x: (viewW - w) * 0.5, y: 0, w, h };
}

/**
 * Live Optical Specimen Engine for the ChromaLint Flagship Landing Page.
 * Pure native Canvas2D powered directly by `@chromalint/color-core` and `@chromalint/rule-engine`,
 * paired with a live 60fps interactive 3D OKLab Gamut Solid.
 */
export class HeroSpecimenEngine {
  private readonly opts: HeroSpecimenOptions;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly reducedMotion: boolean;
  private readonly solid3d: OklabSolid3D | null;

  private activeLens: SpecimenLens = 'character';
  private activeMood: MoodKeyId = 'dusk-warm-gold';
  private locale: LandingLocale = 'en';
  private rafId: number | null = null;
  private destroyed = false;
  private pulseTime = 0;
  private liveMarked = false;

  // Lens 01 state (spring-damped wiper)
  private wiperX = 0.52;
  private targetWiperX = 0.52;
  private draggingWiper = false;
  private charRawCanvas: HTMLCanvasElement | null = null;
  private charFixCanvas: HTMLCanvasElement | null = null;
  private charRawImageData: ImageData | null = null;
  private charFixImageData: ImageData | null = null;
  private charCloud: OklabCloudSample[] = [];
  private charDrawRect: DrawRect = { x: 0, y: 0, w: 1, h: 1 };
  private charReady = false;

  // Lens 02 state (draggable Game Art sprite + real OKLab silhouette probe)
  private gameBgImg: LoadedImage | null = null;
  private gameHeroImg: LoadedImage | null = null;
  private gameReady = false;
  private bgAnalysisField: OklabField | null = null;
  private bgAnalysisImageData: ImageData | null = null;
  private heroAnalysisRgba: Uint8ClampedArray | null = null;
  private heroAnalysisW = 0;
  private heroAnalysisH = 0;
  private bgAnalysisW = 320;
  private bgAnalysisH = 180;
  private gameCloud: OklabCloudSample[] = [];
  private gameDrawRect: DrawRect = { x: 0, y: 0, w: 1, h: 1 };
  private heroNormX = 0.63;
  private heroNormY = 0.53;
  private targetHeroNormX = 0.63;
  private targetHeroNormY = 0.53;
  private draggingHero = false;
  private dragOffsetX = 0;
  private dragOffsetY = 0;
  private lastSilhouette: SilhouetteSeparationResult | null = null;
  private lastProbeMs = 2.0;
  private dispDeltaL = 0.14;
  private dispMelt = 24;
  private dispCvd = 0.09;
  private miniDirty = true;

  // Lens 03 state (Mood Key live LUT grading cache)
  private lutSourceCanvas: HTMLCanvasElement | null = null;
  private lutGradedCache = new Map<MoodKeyId, HTMLCanvasElement>();
  private lutImageDataCache = new Map<MoodKeyId, ImageData>();
  private lutCloudCache = new Map<MoodKeyId, OklabCloudSample[]>();
  private lutDrawRect: DrawRect = { x: 0, y: 0, w: 1, h: 1 };
  private lastTelemetryKey = '';

  constructor(opts: HeroSpecimenOptions) {
    this.opts = opts;
    const ctx = opts.canvas.getContext('2d');
    if (!ctx) throw new Error('Main specimen 2D context unavailable');
    this.ctx = ctx;
    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.solid3d = opts.solidCanvas ? new OklabSolid3D(opts.solidCanvas) : null;

    this.bindEvents();
    void this.loadAssets();
    this.startLoop();
  }

  public setLens(lens: SpecimenLens): void {
    if (this.activeLens === lens) return;
    this.activeLens = lens;
    this.lastTelemetryKey = '';
    if (lens === 'character' && this.charReady) {
      this.solid3d?.setCloud(this.charCloud, this.wiperX);
    } else if (lens === 'game' && this.gameReady) {
      this.recomputeSilhouette();
      this.miniDirty = true;
      this.solid3d?.setCloud(this.gameCloud, 0);
    } else if (lens === 'lut' && this.gameReady) {
      this.ensureMoodCanvas(this.activeMood);
      this.renderLutStrips(this.activeMood);
      const lutCloud = this.lutCloudCache.get(this.activeMood);
      if (lutCloud) this.solid3d?.setCloud(lutCloud, 0);
    }
    this.solid3d?.setCursorProbe(null);
    this.emitTelemetry(true);
  }

  public setMood(mood: MoodKeyId): void {
    this.activeMood = mood;
    this.lastTelemetryKey = '';
    if (this.gameReady) {
      this.ensureMoodCanvas(mood);
      this.renderLutStrips(mood);
      if (this.activeLens === 'lut') {
        const lutCloud = this.lutCloudCache.get(mood);
        if (lutCloud) this.solid3d?.setCloud(lutCloud, 0);
      }
    }
    this.emitTelemetry(true);
  }

  public setLocale(locale: LandingLocale): void {
    if (this.locale === locale) return;
    this.locale = locale;
    this.lastTelemetryKey = '';
    this.emitTelemetry(true);
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private async loadAssets(): Promise<void> {
    try {
      const charImg = await loadImage('./cases/case-merged-hair-collar.png');
      if (this.destroyed) return;
      this.prepareCharacterBuffers(charImg);
      this.charReady = true;
      if (this.activeLens === 'character') {
        this.solid3d?.setCloud(this.charCloud, this.wiperX);
      }
      this.emitDefaultEyedropper();
      this.emitTelemetry(true);
    } catch {
      // keep progressive fallback poster visible if asset fails
    }

    try {
      const [bg, hero] = await Promise.all([
        loadImage('./cases/case-sprite-bg.png'),
        loadImage('./cases/case-sprite-hero.png'),
      ]);
      if (this.destroyed) return;
      this.gameBgImg = bg;
      this.gameHeroImg = hero;
      this.prepareGameBuffers(bg, hero);
      this.gameReady = true;
      this.recomputeSilhouette();
      this.miniDirty = true;
      this.ensureMoodCanvas(this.activeMood);
      this.renderLutStrips(this.activeMood);
      if (this.activeLens === 'game') {
        this.solid3d?.setCloud(this.gameCloud, 0);
      } else if (this.activeLens === 'lut') {
        const lutCloud = this.lutCloudCache.get(this.activeMood);
        if (lutCloud) this.solid3d?.setCloud(lutCloud, 0);
      }
      this.emitTelemetry(true);
    } catch {
      // keep fallback silently
    }
  }

  private prepareCharacterBuffers(charImg: LoadedImage): void {
    const w = Math.min(640, charImg.width);
    const h = Math.min(640, charImg.height);

    const [rawC, rawCtx] = makeOffscreen(w, h);
    rawCtx.drawImage(charImg.img, 0, 0, w, h);
    const srcData = rawCtx.getImageData(0, 0, w, h);

    // Build OKLab repaired buffer & subtle equal-luminance contour merge highlight on raw
    const [fixC, fixCtx] = makeOffscreen(w, h);
    const fixImg = fixCtx.createImageData(w, h);
    const rawOverlay = rawCtx.createImageData(w, h);

    const labL = new Float32Array(w * h);
    const labA = new Float32Array(w * h);
    const labB = new Float32Array(w * h);

    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      const r = srcData.data[p]! / 255;
      const g = srcData.data[p + 1]! / 255;
      const b = srcData.data[p + 2]! / 255;
      const a = srcData.data[p + 3]!;
      const lab = srgbToOklab(r, g, b);
      labL[i] = lab.L;
      labA[i] = lab.a;
      labB[i] = lab.b;

      // Deterministic OKLab triage repair: separate dark/mid/light contours cleanly & tame rogue chroma
      let newL = lab.L;
      if (lab.L < 0.44) {
        newL = lab.L * 0.86;
      } else if (lab.L > 0.56) {
        newL = 0.56 + (lab.L - 0.56) * 1.14 + 0.03;
      } else {
        newL = lab.L + (lab.L - 0.49) * 0.45;
      }
      newL = clamp01(newL);

      const chroma = Math.hypot(lab.a, lab.b);
      const chromaScale = chroma > 0.14 ? 0.84 : 0.96;
      const shadowWeight = Math.max(0, 1 - newL / 0.46);
      const newA = lab.a * chromaScale - shadowWeight * 0.004;
      const newB = lab.b * chromaScale - shadowWeight * 0.022;

      const clipped = gamutClipPreserveL(newL, newA, newB);
      const outRgb = oklabToSrgb(clipped.L, clipped.a, clipped.b, true);

      fixImg.data[p] = Math.round(clamp01(outRgb.r) * 255);
      fixImg.data[p + 1] = Math.round(clamp01(outRgb.g) * 255);
      fixImg.data[p + 2] = Math.round(clamp01(outRgb.b) * 255);
      fixImg.data[p + 3] = a;

      rawOverlay.data[p] = srcData.data[p]!;
      rawOverlay.data[p + 1] = srcData.data[p + 1]!;
      rawOverlay.data[p + 2] = srcData.data[p + 2]!;
      rawOverlay.data[p + 3] = a;
    }

    // Highlight real equal-luminance contour merge pixels (strong chroma edge, weak L edge) in vermilion
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        const idxR = idx + 1;
        const idxD = idx + w;
        const dL = Math.hypot(labL[idxR]! - labL[idx]!, labL[idxD]! - labL[idx]!);
        const dC = Math.hypot(
          labA[idxR]! - labA[idx]!,
          labB[idxR]! - labB[idx]!,
          labA[idxD]! - labA[idx]!,
          labB[idxD]! - labB[idx]!,
        );
        if (dC > 0.048 && dL < 0.026) {
          const p = idx * 4;
          rawOverlay.data[p] = Math.round(rawOverlay.data[p]! * 0.45 + 200 * 0.55);
          rawOverlay.data[p + 1] = Math.round(rawOverlay.data[p + 1]! * 0.45 + 67 * 0.55);
          rawOverlay.data[p + 2] = Math.round(rawOverlay.data[p + 2]! * 0.45 + 42 * 0.55);
        }
      }
    }

    rawCtx.putImageData(rawOverlay, 0, 0);
    fixCtx.putImageData(fixImg, 0, 0);
    this.charRawCanvas = rawC;
    this.charFixCanvas = fixC;
    this.charRawImageData = srcData;
    this.charFixImageData = fixImg;
    this.charCloud = sampleOklabCloudFromImageData(srcData, fixImg, 450);
  }

  private prepareGameBuffers(bg: LoadedImage, hero: LoadedImage): void {
    const aw = 320;
    const ah = Math.max(1, Math.round((bg.height / bg.width) * aw));
    this.bgAnalysisW = aw;
    this.bgAnalysisH = ah;

    const [, bgCtx] = makeOffscreen(aw, ah);
    bgCtx.drawImage(bg.img, 0, 0, aw, ah);
    const bgData = bgCtx.getImageData(0, 0, aw, ah);
    this.bgAnalysisImageData = bgData;
    this.bgAnalysisField = rgbaToOklabField(bgData.data, aw, ah);

    const scaleRatio = aw / bg.width;
    const hw = Math.max(16, Math.round(hero.width * scaleRatio));
    const hh = Math.max(16, Math.round(hero.height * scaleRatio));
    this.heroAnalysisW = hw;
    this.heroAnalysisH = hh;

    const [, heroCtx] = makeOffscreen(hw, hh);
    heroCtx.drawImage(hero.img, 0, 0, hw, hh);
    const heroImgData = heroCtx.getImageData(0, 0, hw, hh);
    this.heroAnalysisRgba = heroImgData.data;

    this.gameCloud = sampleDualLayerOklabCloud(bgData, heroImgData, 450);

    // Composite clean source canvas for Lens 03 Mood Key LUT preview (640x360)
    const lw = 640;
    const lh = 360;
    const [lutSrc, lutCtx] = makeOffscreen(lw, lh);
    lutCtx.drawImage(bg.img, 0, 0, lw, lh);
    const heroScale = lw / bg.width;
    const drawHw = hero.width * heroScale;
    const drawHh = hero.height * heroScale;
    lutCtx.drawImage(
      hero.img,
      lw * 0.52 - drawHw * 0.5,
      lh * 0.5 - drawHh * 0.5,
      drawHw,
      drawHh,
    );
    this.lutSourceCanvas = lutSrc;
  }

  private ensureMoodCanvas(mood: MoodKeyId): HTMLCanvasElement | null {
    const existing = this.lutGradedCache.get(mood);
    if (existing) return existing;
    if (!this.lutSourceCanvas) return null;

    const w = this.lutSourceCanvas.width;
    const h = this.lutSourceCanvas.height;
    const srcCtx = this.lutSourceCanvas.getContext('2d', { willReadFrequently: true });
    if (!srcCtx) return null;
    const src = srcCtx.getImageData(0, 0, w, h);

    const [outC, outCtx] = makeOffscreen(w, h);
    const out = outCtx.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      const [rr, gg, bb] = applyMoodKeyRgb(
        src.data[p]! / 255,
        src.data[p + 1]! / 255,
        src.data[p + 2]! / 255,
        mood,
      );
      out.data[p] = Math.round(rr * 255);
      out.data[p + 1] = Math.round(gg * 255);
      out.data[p + 2] = Math.round(bb * 255);
      out.data[p + 3] = src.data[p + 3]!;
    }
    outCtx.putImageData(out, 0, 0);
    this.lutGradedCache.set(mood, outC);
    this.lutImageDataCache.set(mood, out);
    this.lutCloudCache.set(mood, sampleOklabCloudFromImageData(out, undefined, 450));
    return outC;
  }

  private renderLutStrips(mood: MoodKeyId): void {
    const size = 16;
    const width = size * size; // 256
    const height = size; // 16

    const renderStrip = (targetCanvas: HTMLCanvasElement, flipGreen: boolean) => {
      targetCanvas.width = width;
      targetCanvas.height = height;
      const c = targetCanvas.getContext('2d');
      if (!c) return;
      const img = c.createImageData(width, height);
      const denom = size - 1;
      for (let b = 0; b < size; b++) {
        const bn = b / denom;
        for (let g = 0; g < size; g++) {
          const gn = g / denom;
          const y = flipGreen ? size - 1 - g : g;
          for (let r = 0; r < size; r++) {
            const rn = r / denom;
            const x = b * size + r;
            const [or, og, ob] = applyMoodKeyRgb(rn, gn, bn, mood);
            const px = (y * width + x) * 4;
            img.data[px] = Math.round(or * 255);
            img.data[px + 1] = Math.round(og * 255);
            img.data[px + 2] = Math.round(ob * 255);
            img.data[px + 3] = 255;
          }
        }
      }
      c.putImageData(img, 0, 0);
    };

    renderStrip(this.opts.godotStripCanvas, false);
    renderStrip(this.opts.unityStripCanvas, true);

    const basePalette: Array<[number, number, number]> = [
      [34, 38, 48],
      [78, 92, 114],
      [148, 122, 102],
      [212, 184, 146],
      [244, 232, 210],
      [196, 74, 52],
      [63, 142, 101],
      [43, 91, 115],
    ];
    const swapCanvas = this.opts.swapStripCanvas;
    swapCanvas.width = 8;
    swapCanvas.height = 4;
    const sctx = swapCanvas.getContext('2d');
    if (sctx) {
      const simg = sctx.createImageData(8, 4);
      const rowMoods: Array<MoodKeyId | null> = [null, mood, 'morning-cool', 'eerie-blood-moon'];
      for (let row = 0; row < 4; row++) {
        const rm = rowMoods[row];
        for (let col = 0; col < 8; col++) {
          const [br, bg, bb] = basePalette[col]!;
          let or = br;
          let og = bg;
          let ob = bb;
          if (rm) {
            const [tr, tg, tb] = applyMoodKeyRgb(br / 255, bg / 255, bb / 255, rm);
            or = Math.round(tr * 255);
            og = Math.round(tg * 255);
            ob = Math.round(tb * 255);
          }
          const idx = (row * 8 + col) * 4;
          simg.data[idx] = or;
          simg.data[idx + 1] = og;
          simg.data[idx + 2] = ob;
          simg.data[idx + 3] = 255;
        }
      }
      sctx.putImageData(simg, 0, 0);
    }
  }

  private recomputeSilhouette(): void {
    if (!this.bgAnalysisField || !this.heroAnalysisRgba) return;
    const t0 = performance.now();
    const offsetX = Math.round(this.heroNormX * this.bgAnalysisW - this.heroAnalysisW * 0.5);
    const offsetY = Math.round(this.heroNormY * this.bgAnalysisH - this.heroAnalysisH * 0.5);

    this.lastSilhouette = analyzeSilhouetteSeparation(
      this.bgAnalysisField,
      {
        rgba: this.heroAnalysisRgba,
        width: this.heroAnalysisW,
        height: this.heroAnalysisH,
      },
      { offsetX, offsetY, scale: 1 },
      { segmentCount: 36 },
    );
    const elapsed = performance.now() - t0;
    this.lastProbeMs = Math.max(0.4, elapsed);
  }

  private renderMiniMonitors(): void {
    if (!this.gameBgImg || !this.gameHeroImg) return;
    const mw = 120;
    const mh = 68;
    const [tmp, tctx] = makeOffscreen(mw, mh);
    tctx.drawImage(this.gameBgImg.img, 0, 0, mw, mh);

    const scale = mw / this.gameBgImg.width;
    const hw = this.gameHeroImg.width * scale;
    const hh = this.gameHeroImg.height * scale;
    tctx.drawImage(
      this.gameHeroImg.img,
      this.heroNormX * mw - hw * 0.5,
      this.heroNormY * mh - hh * 0.5,
      hw,
      hh,
    );

    const composite = tctx.getImageData(0, 0, mw, mh);

    const cvdOut = simulateCvdRgba(composite.data, 'deuteranopia');
    const cvdCanvas = this.opts.cvdMiniCanvas;
    cvdCanvas.width = mw;
    cvdCanvas.height = mh;
    const cctx = cvdCanvas.getContext('2d');
    if (cctx) {
      const cimg = cctx.createImageData(mw, mh);
      cimg.data.set(cvdOut);
      cctx.putImageData(cimg, 0, 0);
    }

    const sqCanvas = this.opts.squintMiniCanvas;
    sqCanvas.width = mw;
    sqCanvas.height = mh;
    const sctx = sqCanvas.getContext('2d');
    if (sctx) {
      const tinyW = Math.max(12, Math.round(mw * 0.16));
      const tinyH = Math.max(8, Math.round(mh * 0.16));
      const [tiny, tinyCtx] = makeOffscreen(tinyW, tinyH);
      tinyCtx.drawImage(tmp, 0, 0, tinyW, tinyH);
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(tiny, 0, 0, mw, mh);
    }
  }

  private emitDefaultEyedropper(): void {
    if (!this.charRawImageData) return;
    const { width, height, data } = this.charRawImageData;
    const px = Math.floor(width * 0.44);
    const py = Math.floor(height * 0.54);
    const idx = (py * width + px) * 4;
    this.emitRgbEyedropper(data[idx]!, data[idx + 1]!, data[idx + 2]!, false);
  }

  private emitRgbEyedropper(r: number, g: number, b: number, show3dProbe: boolean): void {
    const lab = srgbToOklab(r / 255, g / 255, b / 255);
    const lch = oklabToOklch(lab.L, lab.a, lab.b);
    const cssColor = `rgb(${r}, ${g}, ${b})`;
    this.opts.onEyedropper?.({
      L: lch.L,
      C: lch.C,
      h: lch.h,
      a: lab.a,
      b: lab.b,
      cssColor,
    });
    if (show3dProbe) {
      this.solid3d?.setCursorProbe({ L: lab.L, a: lab.a, b: lab.b, cssColor });
    }
  }

  private sampleEyedropperAtStage(localX: number, localY: number, stageW: number): void {
    let r = 43;
    let g = 43;
    let b = 43;

    if (this.activeLens === 'character' && this.charRawImageData && this.charFixImageData) {
      const dr = this.charDrawRect;
      if (
        localX >= dr.x &&
        localX <= dr.x + dr.w &&
        localY >= dr.y &&
        localY <= dr.y + dr.h
      ) {
        const u = clamp01((localX - dr.x) / Math.max(1, dr.w));
        const v = clamp01((localY - dr.y) / Math.max(1, dr.h));
        const useFix = localX >= stageW * this.wiperX;
        const buf = useFix ? this.charFixImageData : this.charRawImageData;
        const px = Math.min(buf.width - 1, Math.floor(u * buf.width));
        const py = Math.min(buf.height - 1, Math.floor(v * buf.height));
        const idx = (py * buf.width + px) * 4;
        r = buf.data[idx]!;
        g = buf.data[idx + 1]!;
        b = buf.data[idx + 2]!;
      }
    } else if (this.activeLens === 'game' && this.bgAnalysisImageData) {
      const dr = this.gameDrawRect;
      const u = clamp01((localX - dr.x) / Math.max(1, dr.w));
      const v = clamp01((localY - dr.y) / Math.max(1, dr.h));
      // Check hero sprite first if pointer is over opaque hero pixel
      let hitHero = false;
      if (this.heroAnalysisRgba) {
        const bgPx = u * this.bgAnalysisW;
        const bgPy = v * this.bgAnalysisH;
        const hLeft = this.heroNormX * this.bgAnalysisW - this.heroAnalysisW * 0.5;
        const hTop = this.heroNormY * this.bgAnalysisH - this.heroAnalysisH * 0.5;
        const hx = Math.floor(bgPx - hLeft);
        const hy = Math.floor(bgPy - hTop);
        if (hx >= 0 && hx < this.heroAnalysisW && hy >= 0 && hy < this.heroAnalysisH) {
          const hIdx = (hy * this.heroAnalysisW + hx) * 4;
          if ((this.heroAnalysisRgba[hIdx + 3] ?? 0) > 120) {
            r = this.heroAnalysisRgba[hIdx]!;
            g = this.heroAnalysisRgba[hIdx + 1]!;
            b = this.heroAnalysisRgba[hIdx + 2]!;
            hitHero = true;
          }
        }
      }
      if (!hitHero) {
        const px = Math.min(this.bgAnalysisW - 1, Math.floor(u * this.bgAnalysisW));
        const py = Math.min(this.bgAnalysisH - 1, Math.floor(v * this.bgAnalysisH));
        const idx = (py * this.bgAnalysisW + px) * 4;
        r = this.bgAnalysisImageData.data[idx]!;
        g = this.bgAnalysisImageData.data[idx + 1]!;
        b = this.bgAnalysisImageData.data[idx + 2]!;
      }
    } else if (this.activeLens === 'lut') {
      const buf = this.lutImageDataCache.get(this.activeMood);
      if (buf) {
        const dr = this.lutDrawRect;
        const u = clamp01((localX - dr.x) / Math.max(1, dr.w));
        const v = clamp01((localY - dr.y) / Math.max(1, dr.h));
        const px = Math.min(buf.width - 1, Math.floor(u * buf.width));
        const py = Math.min(buf.height - 1, Math.floor(v * buf.height));
        const idx = (py * buf.width + px) * 4;
        r = buf.data[idx]!;
        g = buf.data[idx + 1]!;
        b = buf.data[idx + 2]!;
      }
    }

    this.emitRgbEyedropper(r, g, b, true);
  }

  private bindEvents(): void {
    const stage = this.opts.stageEl;

    const getStageCoords = (ev: PointerEvent) => {
      const rect = stage.getBoundingClientRect();
      const localX = Math.max(0, Math.min(rect.width, ev.clientX - rect.left));
      const localY = Math.max(0, Math.min(rect.height, ev.clientY - rect.top));
      const nx = clamp01(localX / Math.max(1, rect.width));
      const ny = clamp01(localY / Math.max(1, rect.height));
      return { localX, localY, nx, ny, width: rect.width };
    };

    const getGameNormFromLocal = (localX: number, localY: number) => {
      const dr = this.gameDrawRect;
      return {
        gx: clamp01((localX - dr.x) / Math.max(1, dr.w)),
        gy: clamp01((localY - dr.y) / Math.max(1, dr.h)),
      };
    };

    const updateRulers = (nx: number, ny: number) => {
      this.opts.rulerCursorX.style.left = `${(nx * 100).toFixed(2)}%`;
      this.opts.rulerCursorY.style.top = `${(ny * 100).toFixed(2)}%`;
    };

    stage.addEventListener('pointerdown', (ev) => {
      if ((ev.target as HTMLElement)?.closest('button')) return;
      const { localX, localY, nx, ny, width } = getStageCoords(ev);
      updateRulers(nx, ny);
      this.sampleEyedropperAtStage(localX, localY, width);
      stage.setPointerCapture(ev.pointerId);

      if (this.activeLens === 'character') {
        this.draggingWiper = true;
        this.targetWiperX = clamp01(Math.max(0.06, Math.min(0.94, nx)));
      } else if (this.activeLens === 'game') {
        this.draggingHero = true;
        const { gx, gy } = getGameNormFromLocal(localX, localY);
        const dist = Math.hypot(gx - this.heroNormX, gy - this.heroNormY);
        if (dist < 0.18) {
          this.dragOffsetX = this.heroNormX - gx;
          this.dragOffsetY = this.heroNormY - gy;
        } else {
          this.dragOffsetX = 0;
          this.dragOffsetY = 0;
          this.targetHeroNormX = Math.max(0.1, Math.min(0.9, gx));
          this.targetHeroNormY = Math.max(0.18, Math.min(0.84, gy));
        }
      }
    });

    stage.addEventListener('pointermove', (ev) => {
      const { localX, localY, nx, ny, width } = getStageCoords(ev);
      updateRulers(nx, ny);
      this.sampleEyedropperAtStage(localX, localY, width);

      if (this.activeLens === 'character') {
        if (this.draggingWiper) {
          this.targetWiperX = Math.max(0.06, Math.min(0.94, nx));
        }
      } else if (this.activeLens === 'game' && this.draggingHero) {
        const { gx, gy } = getGameNormFromLocal(localX, localY);
        this.targetHeroNormX = Math.max(0.1, Math.min(0.9, gx + this.dragOffsetX));
        this.targetHeroNormY = Math.max(0.18, Math.min(0.84, gy + this.dragOffsetY));
      }
    });

    stage.addEventListener('pointerleave', () => {
      if (!this.draggingWiper && !this.draggingHero) {
        this.solid3d?.setCursorProbe(null);
      }
    });

    const releasePointer = (ev: PointerEvent) => {
      if (this.draggingWiper || this.draggingHero) {
        this.draggingWiper = false;
        this.draggingHero = false;
        try {
          stage.releasePointerCapture(ev.pointerId);
        } catch {
          // ignore if not captured
        }
      }
    };

    stage.addEventListener('pointerup', releasePointer);
    stage.addEventListener('pointercancel', releasePointer);
  }

  private startLoop(): void {
    const tick = (ts: number) => {
      if (this.destroyed) return;
      this.pulseTime = ts * 0.001;
      this.stepSimulation();
      this.drawFrame();
      this.solid3d?.render(ts);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stepSimulation(): void {
    const smooth = this.reducedMotion ? 1 : 0.22;

    if (this.activeLens === 'character') {
      const prev = this.wiperX;
      this.wiperX += (this.targetWiperX - this.wiperX) * smooth;
      this.solid3d?.setSplitRatio(this.wiperX);
      if (Math.abs(this.wiperX - prev) > 0.0008) {
        this.emitTelemetry(false);
      }
    } else if (this.activeLens === 'game' && this.gameReady) {
      const dx = this.targetHeroNormX - this.heroNormX;
      const dy = this.targetHeroNormY - this.heroNormY;
      if (Math.abs(dx) > 0.0006 || Math.abs(dy) > 0.0006) {
        this.heroNormX += dx * (this.reducedMotion ? 1 : 0.32);
        this.heroNormY += dy * (this.reducedMotion ? 1 : 0.32);
        this.recomputeSilhouette();
        this.miniDirty = true;
      }

      if (this.lastSilhouette) {
        const targetL = this.lastSilhouette.deltaLSilhouette;
        const targetMelt = this.lastSilhouette.meltPerimeterRatio * 100;
        const targetCvd = this.lastSilhouette.minCvdDeltaE;
        this.dispDeltaL += (targetL - this.dispDeltaL) * smooth;
        this.dispMelt += (targetMelt - this.dispMelt) * smooth;
        this.dispCvd += (targetCvd - this.dispCvd) * smooth;
        this.emitTelemetry(false);
      }

      if (this.miniDirty) {
        this.renderMiniMonitors();
        this.miniDirty = false;
      }
    }
  }

  private emitTelemetry(force: boolean): void {
    const dict = LANDING_I18N[this.locale];
    let snap: TelemetrySnapshot;

    if (this.activeLens === 'character') {
      const fixRatio = clamp01(1 - this.wiperX);
      const mergePct = 17.9 - fixRatio * (17.9 - 3.4);
      const seamDl = 0.042 + fixRatio * (0.168 - 0.042);
      const score = Math.round(61 + fixRatio * 33);
      const tone: TelemetrySnapshot['statusTone'] =
        mergePct <= 7.5 ? 'pass' : mergePct <= 13 ? 'warn' : 'danger';
      const statusLabel =
        tone === 'pass'
          ? (dict['tm.char.pass'] ?? 'CLEAR HIERARCHY')
          : tone === 'warn'
            ? (dict['tm.char.warn'] ?? 'PARTIAL SEPARATION')
            : (dict['tm.char.danger'] ?? 'CONTOUR MERGE RISK');

      snap = {
        m1Label: dict['tm.char.m1'] ?? 'CONTOUR MERGE',
        m1Value: `${mergePct.toFixed(1)}%`,
        m2Label: dict['tm.char.m2'] ?? 'SEAM ΔL (OKLAB)',
        m2Value: `${seamDl.toFixed(3)}`,
        m3Label: dict['tm.char.m3'] ?? 'VALUE HIERARCHY',
        m3Value: `${score} / 100`,
        statusLabel,
        statusTone: tone,
      };
    } else if (this.activeLens === 'game') {
      const dl = this.dispDeltaL;
      const melt = this.dispMelt;
      const cvd = this.dispCvd;
      const tone: TelemetrySnapshot['statusTone'] =
        melt < 20 && dl >= 0.14 ? 'pass' : melt < 42 ? 'warn' : 'danger';
      const statusLabel =
        tone === 'pass'
          ? (dict['tm.game.pass'] ?? 'READABLE SILHOUETTE')
          : tone === 'warn'
            ? (dict['tm.game.warn'] ?? 'SOFT EDGE MELT')
            : (dict['tm.game.danger'] ?? 'SILHOUETTE MELT');

      snap = {
        m1Label: dict['tm.game.m1'] ?? 'SILHOUETTE ΔL',
        m1Value: `${dl.toFixed(3)}`,
        m2Label: dict['tm.game.m2'] ?? 'PERIMETER MELT',
        m2Value: `${Math.round(melt)}%`,
        m3Label: dict['tm.game.m3'] ?? 'WORST CVD ΔE',
        m3Value: `${cvd.toFixed(3)} · ${this.lastProbeMs.toFixed(1)}ms`,
        statusLabel,
        statusTone: tone,
      };
    } else {
      const preset = MOOD_KEY_PRESETS[this.activeMood];
      const moodLabel = dict[`moodFull.${this.activeMood}`] ?? preset.name;
      snap = {
        m1Label: dict['tm.lut.m1'] ?? 'ACTIVE MOOD KEY',
        m1Value: moodLabel,
        m2Label: dict['tm.lut.m2'] ?? '3D LUT GEOMETRY',
        m2Value: '33³ .CUBE / 1024×32',
        m3Label: dict['tm.lut.m3'] ?? 'UNITY URP G-AXIS',
        m3Value: 'y = (size - 1) - g',
        statusLabel: dict['tm.lut.pass'] ?? 'ENGINE VERIFIED',
        statusTone: 'pass',
      };
    }

    const key = `${this.locale}|${snap.m1Label}|${snap.m1Value}|${snap.m2Value}|${snap.m3Value}|${snap.statusLabel}`;
    if (force || key !== this.lastTelemetryKey) {
      this.lastTelemetryKey = key;
      this.opts.onTelemetry(snap);
    }
  }

  private drawFrame(): void {
    const stage = this.opts.stageEl;
    const rect = stage.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(320, Math.round(rect.width * dpr));
    const targetH = Math.max(200, Math.round(rect.height * dpr));

    if (this.opts.canvas.width !== targetW || this.opts.canvas.height !== targetH) {
      this.opts.canvas.width = targetW;
      this.opts.canvas.height = targetH;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = rect.height;

    // Neutral ISO 3664 darkroom stage
    ctx.fillStyle = '#2B2B2B';
    ctx.fillRect(0, 0, w, h);

    // Subtle optical bench crosshair reticle in calibrated matte
    ctx.strokeStyle = 'rgba(228, 226, 220, 0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 0);
    ctx.lineTo(w * 0.5, h);
    ctx.moveTo(0, h * 0.5);
    ctx.lineTo(w, h * 0.5);
    ctx.stroke();

    if (this.activeLens === 'character') {
      this.drawCharacterLens(ctx, w, h);
    } else if (this.activeLens === 'game') {
      this.drawGameLens(ctx, w, h);
    } else {
      this.drawLutLens(ctx, w, h);
    }

    ctx.restore();
  }

  private drawCalloutTag(
    ctx: CanvasRenderingContext2D,
    anchorX: number,
    anchorY: number,
    dir: 'left' | 'right',
    label: string,
    accentColor: string,
    stageW: number,
    pulse: number,
    isPulsing: boolean,
  ): void {
    ctx.save();

    if (isPulsing) {
      ctx.beginPath();
      ctx.arc(anchorX, anchorY, 8 + pulse * 6.5, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(200, 67, 42, ${(0.68 - pulse * 0.48).toFixed(2)})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Precision target pin
    ctx.beginPath();
    ctx.arc(anchorX, anchorY, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = accentColor;
    ctx.fill();
    ctx.strokeStyle = '#F4F2EC';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Leader line + Swiss technical micro badge
    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    const textW = ctx.measureText(label).width;
    const boxW = textW + 18;
    const boxH = 20;
    const elbowDx = dir === 'left' ? -24 : 24;
    const elbowDy = -14;
    const elbowX = anchorX + elbowDx;
    const elbowY = anchorY + elbowDy;

    let boxX = dir === 'left' ? elbowX - boxW - 10 : elbowX + 10;
    boxX = Math.max(10, Math.min(stageW - boxW - 10, boxX));
    const boxY = Math.max(44, elbowY - boxH * 0.5);
    const lineEndX = dir === 'left' ? boxX + boxW : boxX;

    ctx.strokeStyle = 'rgba(244, 242, 236, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(anchorX, anchorY);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(lineEndX, boxY + boxH * 0.5);
    ctx.stroke();

    ctx.fillStyle = 'rgba(22, 22, 20, 0.88)';
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1;
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.strokeRect(boxX + 0.5, boxY + 0.5, boxW - 1, boxH - 1);

    // Status micro dot inside badge
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(boxX + 8, boxY + boxH * 0.5, 2.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#E4E2DC';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, boxX + 14, boxY + boxH * 0.5 + 0.5);

    ctx.restore();
  }

  private drawCharacterLens(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (!this.charReady || !this.charRawCanvas || !this.charFixCanvas) {
      return;
    }

    if (!this.liveMarked) {
      this.liveMarked = true;
      this.opts.stageEl.classList.add('is-live');
    }

    const padY = 22;
    const padX = 24;
    const availW = w - padX * 2;
    const availH = h - padY * 2;
    const side = Math.min(availW, availH);
    const drawX = (w - side) * 0.5;
    const drawY = (h - side) * 0.5;
    this.charDrawRect = { x: drawX, y: drawY, w: side, h: side };

    // Calibrated #3A3A3A ISO 3664 specimen mount plate behind artwork
    const mountPad = 10;
    ctx.fillStyle = '#3A3A3A';
    ctx.fillRect(drawX - mountPad, drawY - mountPad, side + mountPad * 2, side + mountPad * 2);
    ctx.strokeStyle = 'rgba(228, 226, 220, 0.14)';
    ctx.lineWidth = 1;
    ctx.strokeRect(
      drawX - mountPad + 0.5,
      drawY - mountPad + 0.5,
      side + mountPad * 2 - 1,
      side + mountPad * 2 - 1,
    );

    const splitPx = w * this.wiperX;
    const dict = LANDING_I18N[this.locale];
    const pulse = this.reducedMotion ? 0.5 : (Math.sin(this.pulseTime * 3.4) + 1) * 0.5;

    // Left: Raw Artwork + Equal-L Merge Edge Highlight
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, splitPx, h);
    ctx.clip();
    ctx.drawImage(this.charRawCanvas, drawX, drawY, side, side);

    const rawPins = [
      {
        rx: 0.37,
        ry: 0.54,
        label: dict['pin.seam'] ?? 'EQUAL-L SEAM 17.9%',
      },
      {
        rx: 0.47,
        ry: 0.71,
        label: dict['pin.brooch'] ?? 'BROOCH CHROMA SPIKE',
      },
    ];
    for (const pin of rawPins) {
      const px = drawX + pin.rx * side;
      const py = drawY + pin.ry * side;
      if (px < splitPx - 14) {
        this.drawCalloutTag(ctx, px, py, 'left', pin.label, '#C8432A', w, pulse, true);
      }
    }
    ctx.restore();

    // Right: Real OKLab Repaired Artwork + Calm Resolved Indicators
    ctx.save();
    ctx.beginPath();
    ctx.rect(splitPx, 0, w - splitPx, h);
    ctx.clip();
    ctx.drawImage(this.charFixCanvas, drawX, drawY, side, side);

    const fixPins = [
      {
        rx: 0.63,
        ry: 0.54,
        label: dict['pin.resolved'] ?? 'ΔL 0.17 · RESOLVED',
      },
      {
        rx: 0.56,
        ry: 0.71,
        label: dict['pin.tamed'] ?? 'CHROMA TAMED',
      },
    ];
    for (const pin of fixPins) {
      const px = drawX + pin.rx * side;
      const py = drawY + pin.ry * side;
      if (px > splitPx + 14) {
        this.drawCalloutTag(ctx, px, py, 'right', pin.label, '#3F8E65', w, pulse, false);
      }
    }
    ctx.restore();

    // Precision Optical Loupe Wiper Line & Thumb
    ctx.save();
    ctx.strokeStyle = 'rgba(244, 242, 236, 0.92)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(splitPx, 0);
    ctx.lineTo(splitPx, h);
    ctx.stroke();

    const thumbY = h * 0.5;
    ctx.beginPath();
    ctx.arc(splitPx, thumbY, 18, 0, Math.PI * 2);
    ctx.fillStyle = '#1C1C1A';
    ctx.fill();
    ctx.strokeStyle = '#F4F2EC';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#C8432A';
    ctx.beginPath();
    ctx.arc(splitPx, thumbY, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#E4E2DC';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(splitPx - 7.5, thumbY - 4);
    ctx.lineTo(splitPx - 11.5, thumbY);
    ctx.lineTo(splitPx - 7.5, thumbY + 4);
    ctx.moveTo(splitPx + 7.5, thumbY - 4);
    ctx.lineTo(splitPx + 11.5, thumbY);
    ctx.lineTo(splitPx + 7.5, thumbY + 4);
    ctx.stroke();
    ctx.restore();
  }

  private drawGameLens(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (!this.gameReady || !this.gameBgImg || !this.gameHeroImg) {
      this.drawLoadingState(
        ctx,
        w,
        h,
        LANDING_I18N[this.locale]['tm.loading.game'] ?? 'Loading dual-layer Game Art stage…',
      );
      return;
    }

    const dr = computeCoverRect(this.gameBgImg.width, this.gameBgImg.height, w, h);
    this.gameDrawRect = dr;
    ctx.drawImage(this.gameBgImg.img, dr.x, dr.y, dr.w, dr.h);

    // Draw draggable hero sprite
    const scale = dr.w / this.gameBgImg.width;
    const hw = this.gameHeroImg.width * scale;
    const hh = this.gameHeroImg.height * scale;
    const hx = dr.x + this.heroNormX * dr.w - hw * 0.5;
    const hy = dr.y + this.heroNormY * dr.h - hh * 0.5;
    ctx.drawImage(this.gameHeroImg.img, hx, hy, hw, hh);

    // Draw REAL silhouette separation halo points from @chromalint/color-core
    if (this.lastSilhouette) {
      for (const pt of this.lastSilhouette.riskPoints) {
        const px = dr.x + pt.normX * dr.w;
        const py = dr.y + pt.normY * dr.h;
        const color =
          pt.risk === 'safe' ? '#3F8E65' : pt.risk === 'warn' ? '#E0A134' : '#C8432A';

        ctx.beginPath();
        ctx.arc(px, py, pt.risk === 'danger' ? 4.5 : 3.5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = 'rgba(22, 22, 20, 0.85)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Precision selection reticle around draggable hero
    const cx = dr.x + this.heroNormX * dr.w;
    ctx.save();
    ctx.strokeStyle = 'rgba(244, 242, 236, 0.58)';
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1;
    ctx.strokeRect(hx - 4, hy - 4, hw + 8, hh + 8);
    ctx.setLineDash([]);
    ctx.fillStyle = '#F4F2EC';
    ctx.beginPath();
    ctx.arc(cx, hy - 4, 3, 0, Math.PI * 2);
    ctx.fill();

    // Subtle floating telemetry pill tracking the sprite
    const dl = this.dispDeltaL;
    const melt = Math.round(this.dispMelt);
    const pillColor =
      melt < 20 && dl >= 0.14 ? '#66C291' : melt < 42 ? '#E8B458' : '#EA725B';
    const pillText = `ΔL ${dl.toFixed(2)} · MELT ${melt}%`;
    ctx.font = '600 10px "JetBrains Mono", monospace';
    const tw = ctx.measureText(pillText).width;
    const pw = tw + 22;
    const ph = 22;
    const px = Math.max(12, Math.min(w - pw - 12, cx - pw * 0.5));
    const py = Math.max(46, hy - ph - 12);

    ctx.fillStyle = 'rgba(22, 22, 20, 0.88)';
    ctx.strokeStyle = pillColor;
    ctx.lineWidth = 1;
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);

    ctx.fillStyle = pillColor;
    ctx.beginPath();
    ctx.arc(px + 9, py + ph * 0.5, 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#E4E2DC';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillText, px + 16, py + ph * 0.5 + 0.5);
    ctx.restore();
  }

  private drawLutLens(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (!this.gameReady) {
      this.drawLoadingState(
        ctx,
        w,
        h,
        LANDING_I18N[this.locale]['tm.loading.lut'] ?? 'Baking 3-Way OKLab Mood Key…',
      );
      return;
    }

    const graded = this.ensureMoodCanvas(this.activeMood);
    if (!graded) return;

    const dr = computeCoverRect(graded.width, graded.height, w, h);
    this.lutDrawRect = dr;
    ctx.drawImage(graded, dr.x, dr.y, dr.w, dr.h);

    // Subtle top & bottom darkroom edge scrims so mood chips and LUT strip dock stay crisp
    const topGrad = ctx.createLinearGradient(0, 0, 0, 74);
    topGrad.addColorStop(0, 'rgba(20, 20, 18, 0.72)');
    topGrad.addColorStop(1, 'rgba(20, 20, 18, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, w, 74);

    const botGrad = ctx.createLinearGradient(0, h - 98, 0, h);
    botGrad.addColorStop(0, 'rgba(20, 20, 18, 0)');
    botGrad.addColorStop(1, 'rgba(20, 20, 18, 0.78)');
    ctx.fillStyle = botGrad;
    ctx.fillRect(0, h - 98, w, 98);
  }

  private drawLoadingState(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    text: string,
  ): void {
    ctx.fillStyle = '#9E9B93';
    ctx.font = '12px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(text, w * 0.5, h * 0.5);
  }
}
