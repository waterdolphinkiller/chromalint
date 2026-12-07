import { beforeEach, describe, expect, it } from 'vitest';
import {
  ChromaRenderer,
  DEFAULT_RENDER_PARAMS,
  createGradingTransformFn,
  gradeSrgbCpu,
} from '../../gl/ChromaRenderer';
import {
  MAX_UNDO_STEPS,
  createDefaultGradingSnapshot,
  useStudioStore,
} from '../../store/studioStore';
import { CASE_PACKS, FACTION_PACKS, STYLE_PACKS, getLocalizedPackText } from '../registry';
import {
  build1DPaletteSwapBundle,
  export3DLutForMoodKey,
  export3DLutForGradeParams,
} from '../export-helpers';
import { DiagnosticClient, DiagnosticCancelledError } from '../diagnosticClient';
import { clearMemoryDb, listProjects, saveProject } from '../db';
import { extractDiagnosticStamps } from '../triage-card';
import { generateDemoCase } from '@chromalint/rule-engine';

describe('useStudioStore', () => {
  beforeEach(() => {
    useStudioStore.setState({
      activeLab: 'character',
      disclosureTier: 'L1',
      canvasMatte: '#3A3A3A',
      locale: 'en',
      mainImage: null,
      backgroundImage: null,
      maskAtlas: null,
      maskRegions: [],
      spriteTransform: { offsetX: 0, offsetY: 0, scale: 1 },
      liveSilhouette: null,
      haloPoints: [],
      grading: createDefaultGradingSnapshot(),
      historyPast: [],
      historyFuture: [],
      variants: [],
      activeVariantId: null,
      compareVariantIds: [],
      matrixCompareOpen: false,
      activeMoodKeyId: null,
      moodKeyIntensity: 1,
      tournament: null,
      overlayMode: 'normal',
      squintEnabled: false,
      cvdMode: 'none',
      splitMode: 'off',
      splitRatio: 0.5,
      flashOriginal: false,
      streamerMode: false,
      streamerSteps: [null, null, null],
      activeStreamerStep: null,
      diagnosticResult: null,
      selectedPinIssueId: null,
      rationaleText: null,
      rationaleSeq: 0,
    });
  });

  it('maintains a capped 20-step undo/redo stack for grading changes', () => {
    const store = useStudioStore.getState();

    // Push 25 distinct lightness edits
    for (let i = 1; i <= 25; i++) {
      store.setGlobalGrade({ deltaL: i * 0.01 });
    }

    expect(useStudioStore.getState().grading.global.deltaL).toBeCloseTo(0.25, 6);
    expect(useStudioStore.getState().historyPast.length).toBe(MAX_UNDO_STEPS);
    expect(useStudioStore.getState().historyFuture.length).toBe(0);

    // Undo all 20 steps
    for (let step = 0; step < MAX_UNDO_STEPS; step++) {
      expect(useStudioStore.getState().undo()).toBe(true);
    }
    // Further undo returns false
    expect(useStudioStore.getState().undo()).toBe(false);
    // Oldest retained snapshot was step 5 (deltaL = 0.05)
    expect(useStudioStore.getState().grading.global.deltaL).toBeCloseTo(0.05, 6);
    expect(useStudioStore.getState().historyFuture.length).toBe(MAX_UNDO_STEPS);

    // Redo 3 steps -> deltaL = 0.08
    expect(useStudioStore.getState().redo()).toBe(true);
    expect(useStudioStore.getState().redo()).toBe(true);
    expect(useStudioStore.getState().redo()).toBe(true);
    expect(useStudioStore.getState().grading.global.deltaL).toBeCloseTo(0.08, 6);

    // New mutation clears redo stack
    useStudioStore.getState().setGlobalGrade({ deltaH: 25 });
    expect(useStudioStore.getState().historyFuture.length).toBe(0);
    expect(useStudioStore.getState().grading.global.deltaH).toBe(25);
  });

  it('manages up to 8 Character Lab A–H variants, fork/select, and matrix compare', () => {
    const slots: string[] = [];
    for (let i = 0; i < 8; i++) {
      useStudioStore.getState().setGlobalGrade({ deltaH: i * 15 });
      const v = useStudioStore.getState().createVariant(`Look ${i + 1}`);
      expect(v).not.toBeNull();
      slots.push(v!.slot);
    }
    expect(slots).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
    // 9th variant is rejected once A–H slots are full
    expect(useStudioStore.getState().createVariant('Overflow')).toBeNull();

    const first = useStudioStore.getState().variants[0];
    const third = useStudioStore.getState().variants[2];
    useStudioStore.getState().selectVariant(first.id);
    expect(useStudioStore.getState().grading.global.deltaH).toBe(0);

    // Multi-select compare toggle
    useStudioStore.getState().toggleCompareVariant(first.id);
    useStudioStore.getState().toggleCompareVariant(third.id);
    expect(useStudioStore.getState().compareVariantIds).toEqual([first.id, third.id]);

    // Deleting frees slot and allows forking
    useStudioStore.getState().deleteVariant(third.id);
    expect(useStudioStore.getState().variants.length).toBe(7);
    expect(useStudioStore.getState().compareVariantIds).toEqual([first.id]);

    const forked = useStudioStore.getState().forkVariant(first.id, 'Forked A');
    expect(forked).not.toBeNull();
    expect(forked!.slot).toBe('C');
    expect(forked!.grading.global.deltaH).toBe(0);
  });

  it('updates Game Art dual-layer sprite transforms, silhouette halos, and 6 Mood Keys', () => {
    useStudioStore.getState().setActiveLab('game');
    useStudioStore.getState().setSpriteTransform({ offsetX: 120, offsetY: 64, scale: 1.5 });
    expect(useStudioStore.getState().spriteTransform).toEqual({
      offsetX: 120,
      offsetY: 64,
      scale: 1.5,
    });

    // Clamps extreme scale
    useStudioStore.getState().setSpriteTransform({ scale: 99 });
    expect(useStudioStore.getState().spriteTransform.scale).toBe(8);

    // Maps silhouette risk points (`danger` -> `melt`)
    useStudioStore.getState().setLiveSilhouette({
      metrics: {
        deltaLSilhouette: 0.06,
        meltPerimeterRatio: 0.42,
        minCvdDeltaE: 0.08,
        worstCvdMode: 'deuteranopia',
        meanLIn: 0.3,
        meanLOut: 0.28,
      },
      riskPoints: [
        { x: 320, y: 144, normX: 0.5, normY: 0.4, localDeltaL: 0.02, minCvdDeltaE: 0.05, risk: 'danger' },
        { x: 384, y: 180, normX: 0.6, normY: 0.5, localDeltaL: 0.14, minCvdDeltaE: 0.2, risk: 'safe' },
      ],
      status: 'melting',
      issues: [],
      prescriptions: [],
      elapsedMs: 2.1,
    });
    expect(useStudioStore.getState().haloPoints).toEqual([
      { x: 0.5, y: 0.4, risk: 'melt', radius: 0.0085 },
      { x: 0.6, y: 0.5, risk: 'safe', radius: 0.0085 },
    ]);

    // Applies a Game Art Mood Key cleanly
    useStudioStore.getState().applyMoodKey('dusk-warm-gold', 0.8);
    const state = useStudioStore.getState();
    expect(state.activeMoodKeyId).toBe('dusk-warm-gold');
    expect(state.grading.threeWay.strength).toBeCloseTo(0.8, 5);
    expect(state.grading.threeWay.highlightTint.b).toBeGreaterThan(0);
    expect(state.grading.global.contrast).not.toBe(0);

    // Clearing Mood Key resets both 3-way strength and Mood Key global deltaL/deltaC/contrast
    useStudioStore.getState().applyMoodKey(null);
    const cleared = useStudioStore.getState();
    expect(cleared.activeMoodKeyId).toBeNull();
    expect(cleared.grading.threeWay.strength).toBe(0);
    expect(cleared.grading.global.deltaL).toBe(0);
    expect(cleared.grading.global.deltaC).toBe(0);
    expect(cleared.grading.global.contrast).toBe(0);
  });

  it('supports Streamer Mode Step 1->2->3 snapshots and Live Rationale Pill', () => {
    useStudioStore.getState().setStreamerMode(true);
    useStudioStore.getState().setGlobalGrade({ deltaL: 0.12 });
    useStudioStore.getState().setOverlayMode('value-3');
    useStudioStore.getState().captureStreamerStep(0, 'Step 1: Value Check');

    useStudioStore.getState().setGlobalGrade({ deltaL: -0.05 });
    useStudioStore.getState().setOverlayMode('normal');
    useStudioStore.getState().captureStreamerStep(1, 'Step 2: Collar Lift');

    useStudioStore.getState().applyStreamerStep(0);
    expect(useStudioStore.getState().overlayMode).toBe('value-3');
    expect(useStudioStore.getState().grading.global.deltaL).toBeCloseTo(0.12, 5);

    useStudioStore.getState().showRationale('Value separation increased by +0.12 L');
    expect(useStudioStore.getState().rationaleText).toBe('Value separation increased by +0.12 L');
    expect(useStudioStore.getState().rationaleSeq).toBe(1);
    useStudioStore.getState().clearRationale();
    expect(useStudioStore.getState().rationaleText).toBeNull();
  });

  it('loads built-in procedural demo cases into store', () => {
    useStudioStore.getState().loadDemoCase('case-sprite-background-melt');
    const st = useStudioStore.getState();
    expect(st.activeLab).toBe('game');
    expect(st.mainImage?.width).toBe(128);
    expect(st.backgroundImage?.width).toBe(640);
  });
});

describe('ChromaRenderer headless CPU pipeline, registry & exports', () => {
  it('renders graded RGBA buffers accurately in headless mode and creates valid 3D LUT transforms', () => {
    const renderer = new ChromaRenderer(null);
    expect(renderer.backend).toBe('headless');

    // 4x4 mid-red image
    const pixels = new Uint8ClampedArray(4 * 4 * 4);
    for (let i = 0; i < 16; i++) {
      pixels[i * 4] = 180;
      pixels[i * 4 + 1] = 60;
      pixels[i * 4 + 2] = 70;
      pixels[i * 4 + 3] = 255;
    }
    renderer.setMainImage(pixels, 4, 4);

    const liftedParams = {
      ...DEFAULT_RENDER_PARAMS,
      global: { ...DEFAULT_RENDER_PARAMS.global, deltaL: 0.15 },
    };
    const out = renderer.renderToRgba(liftedParams);
    expect(out.width).toBe(4);
    expect(out.height).toBe(4);
    // Lightness lift raises pixel brightness
    expect(out.data[0]).toBeGreaterThan(180);

    const fn = createGradingTransformFn(liftedParams);
    const [r, g, b] = fn(0.5, 0.25, 0.25);
    const [r2, g2, b2] = gradeSrgbCpu(0.5, 0.25, 0.25, liftedParams);
    expect(r).toBeCloseTo(r2, 5);
    expect(g).toBeCloseTo(g2, 5);
    expect(b).toBeCloseTo(b2, 5);

    // 3D LUT exports work cleanly without DOM
    const cubeText = export3DLutForMoodKey('rainy-neon', 'cube', false) as string;
    expect(cubeText).toContain('LUT_3D_SIZE 33');
    const unityStrip = export3DLutForGradeParams(liftedParams, 'unity', 'test', false);
    expect(typeof unityStrip).toBe('object');
    if (typeof unityStrip !== 'string') {
      expect(unityStrip.engine).toBe('unity');
      expect(unityStrip.png.length).toBeGreaterThan(100);
    }

    const swapBundle = build1DPaletteSwapBundle(
      [{ r: 220, g: 40, b: 40 }, { r: 40, g: 40, b: 40 }],
      [{ name: 'Cobalt', colors: [{ r: 40, g: 110, b: 220 }, { r: 30, g: 40, b: 60 }] }],
    );
    expect(swapBundle.lut.width).toBe(2);
    expect(swapBundle.lut.height).toBe(2);
    expect(swapBundle.shaders.godot4).toContain('shader_type canvas_item');
    expect(swapBundle.shaders.unityUrp).toContain('Shader');

    // Verify CPU fallback renders `squint` blur and `contour-merge` highlight accurately
    const edgeW = 16;
    const edgeH = 8;
    const edgeBuf = new Uint8ClampedArray(edgeW * edgeH * 4);
    for (let y = 0; y < edgeH; y++) {
      for (let x = 0; x < edgeW; x++) {
        const i = (y * edgeW + x) * 4;
        if (x < edgeW / 2) {
          // Equal-luminance teal (~L=0.58)
          edgeBuf[i] = 20;
          edgeBuf[i + 1] = 148;
          edgeBuf[i + 2] = 148;
        } else {
          // Equal-luminance crimson/rust (~L=0.58)
          edgeBuf[i] = 200;
          edgeBuf[i + 1] = 92;
          edgeBuf[i + 2] = 92;
        }
        edgeBuf[i + 3] = 255;
      }
    }
    renderer.setMainImage(edgeBuf, edgeW, edgeH);

    const squintOut = renderer.renderToRgba({
      ...DEFAULT_RENDER_PARAMS,
      overlayMode: 'squint',
    });
    // Squint blurs across the vertical boundary so left-adjacent pixel picks up red channel > 25
    const seamLeftIdx = (4 * edgeW + 7) * 4;
    expect(squintOut.data[seamLeftIdx]).toBeGreaterThan(25);

    const mergeOut = renderer.renderToRgba({
      ...DEFAULT_RENDER_PARAMS,
      overlayMode: 'contour-merge',
    });
    // Seam pixel is highlighted red (R >> G), while interior flat pixel stays desaturated gray (R === G)
    const interiorIdx = (4 * edgeW + 2) * 4;
    expect(mergeOut.data[seamLeftIdx]).toBeGreaterThan(mergeOut.data[seamLeftIdx + 1] + 50);
    expect(Math.abs(mergeOut.data[interiorIdx] - mergeOut.data[interiorIdx + 1])).toBeLessThanOrEqual(2);

    renderer.dispose();
  });

  it('bundles all 15 offline registry packs with working i18n lookup', () => {
    expect(STYLE_PACKS.length).toBe(7);
    expect(CASE_PACKS.length).toBe(4);
    expect(FACTION_PACKS.length).toBe(4);
    const ghibli = STYLE_PACKS.find((p) => p.id === 'ghibli-daylight')!;
    expect(getLocalizedPackText(ghibli, 'zh').name.length).toBeGreaterThan(0);
    expect(getLocalizedPackText(ghibli, 'ja').name.length).toBeGreaterThan(0);
    expect(getLocalizedPackText(ghibli, 'en').name).toBe('Ghibli Daylight Painterly');
  });

  it('runs DiagnosticClient off-worker fallback with latest-wins cancellation, DB fallback, and Triage Card stamps', async () => {
    const client = new DiagnosticClient(false);
    const demo = generateDemoCase('case-merged-hair-collar');

    // Trigger two rapid analyze requests: first gets superseded, second resolves
    const p1 = client.analyze({
      mode: 'character',
      rgba: demo.foreground.rgba,
      width: demo.foreground.width,
      height: demo.foreground.height,
      label: 'demo-1',
    });
    const p2 = client.analyze({
      mode: 'character',
      rgba: demo.foreground.rgba,
      width: demo.foreground.width,
      height: demo.foreground.height,
      label: 'demo-2',
    });

    await expect(p1).rejects.toBeInstanceOf(DiagnosticCancelledError);
    const res = await p2;
    expect(res.report.containsRawPixels).toBe(false);

    const stamps = extractDiagnosticStamps(res.report);
    expect(stamps.length).toBeGreaterThan(0);

    // Local DB fallback CRUD
    clearMemoryDb();
    await saveProject({
      id: 'proj-1',
      name: 'Hero Sheet',
      mode: 'character',
      activeStylePackId: 'ghibli-daylight',
      createdAt: '2026-12-07T00:00:00.000Z',
      updatedAt: '2026-12-07T00:00:00.000Z',
      globalGrade: DEFAULT_RENDER_PARAMS.global,
      threeWay: DEFAULT_RENDER_PARAMS.threeWay,
      gamutMask: DEFAULT_RENDER_PARAMS.gamutMask,
    });
    const projects = await listProjects();
    expect(projects.length).toBe(1);
    expect(projects[0].name).toBe('Hero Sheet');

    client.dispose();
  });
});
