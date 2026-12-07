import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCREENSHOTS_DIR = path.resolve(__dirname, '../../../docs/screenshots');

fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

interface ErrorTracker {
  consoleErrors: string[];
  pageErrors: string[];
  webglErrors: string[];
}

function attachErrorTrackers(page: Page): ErrorTracker {
  const tracker: ErrorTracker = {
    consoleErrors: [],
    pageErrors: [],
    webglErrors: [],
  };

  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error') {
      tracker.consoleErrors.push(text);
    }
    if (/webgl|shader|glsl|invalid_operation|framebuffer/i.test(text) && msg.type() !== 'log') {
      tracker.webglErrors.push(`[${msg.type()}] ${text}`);
    }
  });

  page.on('pageerror', (err) => {
    tracker.pageErrors.push(err.message);
  });

  return tracker;
}

function assertZeroErrors(tracker: ErrorTracker): void {
  expect(tracker.pageErrors, `Page errors: ${tracker.pageErrors.join(' | ')}`).toEqual([]);
  expect(tracker.consoleErrors, `Console errors: ${tracker.consoleErrors.join(' | ')}`).toEqual(
    [],
  );
  expect(tracker.webglErrors, `WebGL errors: ${tracker.webglErrors.join(' | ')}`).toEqual([]);
}

async function waitForMainStudioReady(page: Page): Promise<void> {
  const mainCanvas = page.locator('section[aria-label="Interactive Color Triage Canvas"] canvas').first();
  await expect(mainCanvas).toBeVisible();
  await expect
    .poll(async () => {
      return mainCanvas.evaluate((el: HTMLCanvasElement) => ({
        w: el.width,
        h: el.height,
        rectW: el.getBoundingClientRect().width,
        rectH: el.getBoundingClientRect().height,
      }));
    })
    .toEqual(
      expect.objectContaining({
        w: expect.any(Number),
        h: expect.any(Number),
      }),
    );

  // Wait for initial off-thread Worker analysis to finish
  await expect(page.getByText('Analyzing OKLab…')).toBeHidden({ timeout: 15_000 });
}

test.describe('ChromaLint Studio E2E Smoke Suite', () => {
  test('1. Character Lab Boot & WebGL2 Zero-Error Render', async ({ page }) => {
    const errors = attachErrorTrackers(page);

    const casePngPromise = page.waitForResponse(
      (res) => res.url().includes('/cases/case-merged-hair-collar.png') && res.status() === 200,
    );

    await page.goto('/studio.html');
    const casePngResp = await casePngPromise;
    expect(casePngResp.headers()['content-type'] ?? '').toContain('image/png');

    await waitForMainStudioReady(page);

    // Confirm real 640x640 artwork loaded onto the WebGL2 canvas
    const mainCanvas = page
      .locator('section[aria-label="Interactive Color Triage Canvas"] canvas')
      .first();
    await expect
      .poll(() =>
        mainCanvas.evaluate((el: HTMLCanvasElement) => ({ width: el.width, height: el.height })),
      )
      .toEqual({ width: 640, height: 640 });

    // Verify 60-30-10 proportional balance bar renders
    await expect(page.getByText('60-30-10 Balance')).toBeVisible();

    // Verify interactive 3D OKLab Gamut Solid renders non-blank in Studio Checkup tab
    const studioSolidCanvas = page.locator('[data-testid="studio-oklab-solid-canvas"]');
    await expect(studioSolidCanvas).toBeVisible();
    await expect
      .poll(() =>
        studioSolidCanvas.evaluate((el: HTMLCanvasElement) => {
          if (el.width <= 100 || el.height <= 100) return { ok: false, unique: 0 };
          const ctx = el.getContext('2d');
          if (!ctx) return { ok: false, unique: 0 };
          const data = ctx.getImageData(0, 0, el.width, el.height).data;
          const seen = new Set<number>();
          for (let i = 0; i < data.length; i += 64) {
            const key =
              ((data[i]! >> 3) << 10) | ((data[i + 1]! >> 3) << 5) | (data[i + 2]! >> 3);
            seen.add(key);
            if (seen.size >= 12) break;
          }
          return { ok: seen.size >= 12, unique: seen.size };
        }),
      )
      .toEqual(expect.objectContaining({ ok: true }));

    // Verify pulsing diagnostic pins render directly over artwork
    const pins = page.locator('.diagnostic-pin-pulse');
    await expect(pins.first()).toBeVisible();
    expect(await pins.count()).toBeGreaterThanOrEqual(1);

    // Wait a moment for final frame settle before full-window screenshot
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'character-lab-triage.png'),
      fullPage: false,
    });

    assertZeroErrors(errors);
  });

  test('2. Interactive Slider Repair & Zero Fake SAM2', async ({ page }) => {
    const errors = attachErrorTrackers(page);

    await page.goto('/studio.html');
    await waitForMainStudioReady(page);

    // Switch to L3 disclosure tier & Tune tab so all segmentation controls are mounted
    await page.getByRole('button', { name: 'L3', exact: true }).click();
    await page.getByRole('tab', { name: 'Tune' }).click();

    // Verify ZERO fake SAM2 controls or references exist anywhere in DOM
    await expect(page.getByText(/sam2/i)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /sam2/i })).toHaveCount(0);

    // Confirm honest L1/L2 local segmentation tools ARE present
    await expect(page.getByRole('button', { name: 'L1 Soft Pick' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'L2 Wand' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'L2 Brush' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Import .PSD Layers' })).toBeVisible();

    // Adjust interactive L1 triage slider and assert live rationale pill updates cleanly
    const contourSlider = page.getByRole('slider', { name: 'Separate Contour Value' });
    await expect(contourSlider).toBeVisible();
    await contourSlider.fill('0.35');
    await contourSlider.dispatchEvent('input');

    await expect(page.getByRole('status').filter({ hasText: /Contour Value Separation/i })).toBeVisible();
    await expect(contourSlider).toHaveValue('0.35');

    // Toggle Split-Screen Wiper and confirm BEFORE / AFTER markers appear
    const splitBtn = page.getByRole('button', { name: /Split Off/i });
    await expect(splitBtn).toBeVisible();
    await splitBtn.click();

    await expect(page.getByRole('button', { name: /Vertical Split/i })).toBeVisible();
    await expect(page.getByText('BEFORE', { exact: true })).toBeVisible();
    await expect(page.getByText('AFTER', { exact: true })).toBeVisible();

    assertZeroErrors(errors);
  });

  test('3. Game Art Lab Dual-Layer Drag & Live Silhouette Halo', async ({ page }) => {
    const errors = attachErrorTrackers(page);

    await page.goto('/studio.html');
    await waitForMainStudioReady(page);

    const bgPromise = page.waitForResponse(
      (res) => res.url().includes('/cases/case-sprite-bg.png') && res.status() === 200,
    );
    const heroPromise = page.waitForResponse(
      (res) => res.url().includes('/cases/case-sprite-hero.png') && res.status() === 200,
    );

    await page.getByRole('tab', { name: 'Game Art Lab' }).click();

    const [bgResp, heroResp] = await Promise.all([bgPromise, heroPromise]);
    expect(bgResp.headers()['content-type'] ?? '').toContain('image/png');
    expect(heroResp.headers()['content-type'] ?? '').toContain('image/png');

    await waitForMainStudioReady(page);

    // Wait for real 960x540 Game Art background scene to bind
    const mainCanvas = page
      .locator('section[aria-label="Interactive Color Triage Canvas"] canvas')
      .first();
    await expect
      .poll(() =>
        mainCanvas.evaluate((el: HTMLCanvasElement) => ({ width: el.width, height: el.height })),
      )
      .toEqual({ width: 960, height: 540 });

    // Confirm Silhouette Separation HUD renders ΔL, Melt %, and Worst CVD ΔE
    const hudContainer = page.locator('div').filter({ hasText: /^Silhouette Separation/ }).first();
    await expect(hudContainer).toBeVisible();
    await expect(hudContainer).toContainText('ΔL');
    await expect(hudContainer).toContainText('Melt');
    await expect(hudContainer).toContainText('Worst CVD ΔE');

    // Allow Worker background cache to settle before dragging
    await page.waitForTimeout(350);

    const readHudTelemetry = async (): Promise<string> => {
      const text = await hudContainer.innerText();
      return text.replace(/\s+/g, ' ').trim();
    };

    const box = await mainCanvas.boundingBox();
    expect(box).not.toBeNull();
    const canvasBox = box!;

    // Drag foreground hero sprite into the bright clearing (left side)
    const startX = canvasBox.x + canvasBox.width * 0.58;
    const startY = canvasBox.y + canvasBox.height * 0.5;
    const brightX = canvasBox.x + canvasBox.width * 0.22;
    const brightY = canvasBox.y + canvasBox.height * 0.44;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(brightX, brightY, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(300);

    const clearingTelemetry = await readHudTelemetry();
    expect(clearingTelemetry).toMatch(/ΔL\s+\d+\.\d{2}/);
    expect(clearingTelemetry).toMatch(/Melt\s+\d+%/);
    expect(clearingTelemetry).toMatch(/Worst CVD ΔE\s+\d+\.\d{2}/);

    // Drag foreground hero sprite into the dark shadow archway (right side)
    const archwayX = canvasBox.x + canvasBox.width * 0.72;
    const archwayY = canvasBox.y + canvasBox.height * 0.54;

    await page.mouse.move(brightX, brightY);
    await page.mouse.down();
    await page.mouse.move(archwayX, archwayY, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(350);

    const archwayTelemetry = await readHudTelemetry();
    expect(archwayTelemetry).toMatch(/ΔL\s+\d+\.\d{2}/);
    expect(archwayTelemetry).toMatch(/Melt\s+\d+%/);
    expect(archwayTelemetry).toMatch(/Worst CVD ΔE\s+\d+\.\d{2}/);

    // Live silhouette metrics must react to sprite movement across lighting zones
    expect(archwayTelemetry).not.toEqual(clearingTelemetry);

    // Verify corner CVD & 15% Squint mini-monitors render with valid canvas dimensions
    await expect(page.getByText('CVD Check')).toBeVisible();
    await expect(page.getByText('15% Squint')).toBeVisible();

    const miniCanvases = page.locator(
      'section[aria-label="Interactive Color Triage Canvas"] canvas',
    );
    expect(await miniCanvases.count()).toBe(3); // main + CVD mini + Squint mini
    for (const idx of [1, 2]) {
      const dims = await miniCanvases.nth(idx).evaluate((el: HTMLCanvasElement) => ({
        w: el.width,
        h: el.height,
      }));
      expect(dims.w).toBeGreaterThan(0);
      expect(dims.h).toBeGreaterThan(0);
    }

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'game-art-dual-layer.png'),
      fullPage: false,
    });

    assertZeroErrors(errors);
  });

  test('4. Production Export Hub — .cube 3D LUT & 1D Palette Swap LUT', async ({ page }) => {
    const errors = attachErrorTrackers(page);

    await page.goto('/studio.html');
    await waitForMainStudioReady(page);

    await page.getByRole('button', { name: /Export Hub/i }).click();
    const dialog = page.getByRole('dialog', { name: 'Export Hub' });
    await expect(dialog).toBeVisible();

    // 1. Switch to 3D Atmospheric LUT tab and verify .cube 3D LUT download
    await dialog.getByRole('button', { name: '3D Atmospheric LUT' }).click();

    const cubeDownloadPromise = page.waitForEvent('download');
    await dialog.getByRole('button', { name: '.CUBE', exact: true }).click();
    const cubeDownload = await cubeDownloadPromise;
    expect(cubeDownload.suggestedFilename()).toMatch(/\.cube$/i);

    const cubePath = await cubeDownload.path();
    expect(cubePath).not.toBeNull();
    const cubeContent = fs.readFileSync(cubePath!, 'utf8');
    expect(cubeContent).toContain('LUT_3D_SIZE 33');

    const tripletLines = cubeContent
      .split(/\r?\n/)
      .filter((line) => /^\d+\.\d+\s+\d+\.\d+\s+\d+\.\d+$/.test(line.trim()));
    expect(tripletLines.length).toBe(33 * 33 * 33);

    // 2. Switch to 1D Swap LUT & Shaders tab
    await dialog.getByRole('button', { name: '1D Swap LUT & Shaders' }).click();

    // Verify Godot 4 .gdshader code block renders
    const shaderPre = dialog.locator('pre');
    await expect(shaderPre).toBeVisible();
    await expect(shaderPre).toContainText('shader_type canvas_item');

    // Switch to Unity URP HLSL (.shader) tab and verify code block renders
    await dialog.getByRole('button', { name: 'Unity URP HLSL (.shader)' }).click();
    await expect(shaderPre).toContainText('Shader "');
    await expect(shaderPre).toContainText('HLSLPROGRAM');

    // Switch back to Godot 4 tab for crisp screenshot or keep shaders visible, then trigger PNG download
    await dialog.getByRole('button', { name: 'Godot 4 (.gdshader)' }).click();

    const swapPngPromise = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download LUT .PNG' }).click();
    const swapPngDownload = await swapPngPromise;
    expect(swapPngDownload.suggestedFilename()).toMatch(/\.png$/i);

    const swapPngPath = await swapPngDownload.path();
    expect(swapPngPath).not.toBeNull();
    const pngBytes = fs.readFileSync(swapPngPath!);
    // Verify exact PNG magic header: 89 50 4E 47 0D 0A 1A 0A (\x89PNG\r\n\x1a\n)
    expect(pngBytes.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'export-hub-lut.png'),
      fullPage: false,
    });

    assertZeroErrors(errors);
  });

  test('5. BYO AI Privacy Guard (Zero Outbound Network)', async ({ page }) => {
    const errors = attachErrorTrackers(page);
    const outboundRequests: string[] = [];

    page.on('request', (req) => {
      const url = req.url();
      const isLocal =
        url.startsWith('http://127.0.0.1:') ||
        url.startsWith('http://localhost:') ||
        url.startsWith('data:') ||
        url.startsWith('blob:');
      if (!isLocal) {
        outboundRequests.push(url);
      }
    });

    await page.goto('/studio.html');
    await waitForMainStudioReady(page);

    await page.getByRole('button', { name: /AI Coach/i }).click();
    const drawer = page.getByRole('dialog', { name: 'Optional BYO AI Coach' });
    await expect(drawer).toBeVisible();

    // Verify Sanitized JSON-Only / containsRawPixels: false privacy lock badge
    await expect(
      drawer.getByText('Sanitized JSON-Only · containsRawPixels: false'),
    ).toBeVisible();

    // Inspect serialized JSON payload and verify strict schema privacy invariants
    await drawer.getByRole('button', { name: 'Inspect Sanitized JSON' }).click();
    const payloadPre = drawer.locator('pre');
    await expect(payloadPre).toBeVisible();
    const payloadText = await payloadPre.innerText();
    expect(payloadText).toContain('"containsRawPixels": false');
    expect(payloadText).toContain('"privacyMode": "sanitized-json-only"');
    expect(payloadText).not.toContain('data:image/');

    // Verify offline deterministic coach runs locally with zero outbound network requests
    const providerSelect = drawer.locator('select');
    await expect(providerSelect).toHaveValue('offline');

    await drawer.getByRole('button', { name: 'Run Optical Critique' }).click();
    await expect(drawer.getByText('Diagnosis Summary')).toBeVisible();
    await expect(drawer.getByText('Recommended Adjustments')).toBeVisible();
    expect(await drawer.locator('ul li').count()).toBeGreaterThanOrEqual(1);

    expect(
      outboundRequests,
      `Unexpected outbound network requests: ${outboundRequests.join(', ')}`,
    ).toEqual([]);

    assertZeroErrors(errors);
  });
});

test.describe('ChromaLint Flagship Landing Page E2E Suite', () => {
  test('6. Landing Theme, Valid JSON-LD @graph, SEO/GEO Artifacts & Screenshots', async ({
    page,
    request,
  }) => {
    const errors = attachErrorTrackers(page);

    const casePngPromise = page.waitForResponse(
      (res) => res.url().includes('/cases/case-merged-hair-collar.png') && res.status() === 200,
    );

    await page.goto('/');
    await casePngPromise;

    // Verify Gallery Alabaster background (#F4F2EC => rgb(244, 242, 236))
    const bgColor = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bgColor).toBe('rgb(244, 242, 236)');

    // Verify Hero headline, optical specimen canvas, live 3D OKLab solid, and OKLCH eyedropper
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Fix values first.');
    const specimenCanvas = page.locator('#specimen-canvas');
    await expect(specimenCanvas).toBeVisible();
    await expect
      .poll(() =>
        specimenCanvas.evaluate((el: HTMLCanvasElement) => ({ w: el.width, h: el.height })),
      )
      .toEqual(expect.objectContaining({ w: expect.any(Number), h: expect.any(Number) }));

    const solidCanvas = page.locator('.oklab-solid-canvas');
    await expect(solidCanvas).toBeVisible();
    await expect
      .poll(() =>
        solidCanvas.evaluate((el: HTMLCanvasElement) => ({
          ok: el.width > 100 && el.height > 100,
        })),
      )
      .toEqual({ ok: true });
    await expect(page.locator('#eyedropper-values')).toHaveText(/L \d\.\d{2} · C \d\.\d{2} · h \d+°/);

    // Validate SEO/GEO <head> hardening
    await expect(page.locator('link[rel="alternate"][href*="?lang="]')).toHaveCount(0);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://chromalint.dev/',
    );
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      /max-snippet:-1.*max-image-preview:large.*max-video-preview:-1/,
    );
    const plainAlternates = page.locator('link[rel="alternate"][type="text/plain"]');
    await expect(plainAlternates).toHaveCount(2);
    await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute('content', '1440');
    await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute('content', '900');

    // Validate unified < 8ms Probe metric (zero stale 1.58ms marketing claims)
    await expect(page.locator('.spec-strip')).toContainText('< 8ms Probe');
    await expect(page.locator('body')).not.toContainText('1.58ms');

    // Validate ARIA tab & tabpanel wiring on Hero lenses and CLI console
    await expect(page.locator('#tab-lens-character')).toHaveAttribute(
      'aria-controls',
      'panel-optical-specimen',
    );
    await expect(page.locator('#panel-optical-specimen')).toHaveAttribute('role', 'tabpanel');
    await expect(page.locator('#panel-optical-specimen')).toHaveAttribute(
      'aria-labelledby',
      'tab-lens-character',
    );
    await expect(page.locator('#tab-cli-check')).toHaveAttribute(
      'aria-controls',
      'panel-cli-output',
    );
    await expect(page.locator('#panel-cli-output')).toHaveAttribute('role', 'tabpanel');
    await expect(page.locator('#panel-cli-output')).toHaveAttribute(
      'aria-labelledby',
      'tab-cli-check',
    );

    // Validate JSON-LD @graph contains SoftwareApplication (with datePublished/dateModified) + FAQPage + HowTo
    const ldJsonText = await page.locator('script[type="application/ld+json"]').textContent();
    expect(ldJsonText).toBeTruthy();
    const parsedLd = JSON.parse(ldJsonText!);
    expect(Array.isArray(parsedLd['@graph'])).toBe(true);
    const graphTypes = parsedLd['@graph'].map((n: { '@type': string }) => n['@type']);
    expect(graphTypes).toEqual(
      expect.arrayContaining(['SoftwareApplication', 'FAQPage', 'HowTo']),
    );
    const softwareNode = parsedLd['@graph'].find(
      (n: { '@type': string }) => n['@type'] === 'SoftwareApplication',
    );
    expect(softwareNode.datePublished).toBe('2026-12-07');
    expect(softwareNode.dateModified).toBe('2026-12-07');

    // Verify non-empty 200 responses for SEO/GEO/AI crawler endpoints
    for (const endpoint of [
      '/llms.txt',
      '/llms-full.txt',
      '/robots.txt',
      '/sitemap.xml',
      '/og-preview.png',
    ]) {
      const resp = await request.get(endpoint);
      expect(resp.status(), `Expected 200 for ${endpoint}`).toBe(200);
      const body = await resp.body();
      expect(body.byteLength, `Expected non-empty body for ${endpoint}`).toBeGreaterThan(100);
    }

    // Let specimen canvas settle, capture above-the-fold Hero Lens 01 screenshot
    await page.waitForTimeout(350);
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'landing-hero.png'),
      fullPage: false,
    });

    // Instant-scroll through page so all sections reveal & lazy images load before full-page capture
    await page.evaluate(async () => {
      const step = Math.max(350, Math.floor(window.innerHeight * 0.75));
      for (let y = 0; y <= document.body.scrollHeight; y += step) {
        window.scrollTo({ top: y, behavior: 'instant' });
        await new Promise((r) => setTimeout(r, 80));
      }
      window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' });
      await new Promise((r) => setTimeout(r, 120));
      window.scrollTo({ top: 0, behavior: 'instant' });
      await new Promise((r) => setTimeout(r, 350));
    });

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'landing-full.png'),
      fullPage: true,
    });

    assertZeroErrors(errors);
  });

  test('7. Interactive Hero 3 Live Lenses & EN / 中文 / 日本語 Switcher', async ({ page }) => {
    const errors = attachErrorTrackers(page);

    await page.goto('/');
    const stage = page.locator('#specimen-stage');
    await expect(stage).toBeVisible();
    await page.waitForTimeout(350);

    // Lens 01: drag Optical Loupe Wiper and verify contour merge readout reacts
    const initialMerge = await page.locator('#tm-1-v').innerText();
    const stageBox = (await stage.boundingBox())!;
    await page.mouse.move(stageBox.x + stageBox.width * 0.52, stageBox.y + stageBox.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(stageBox.x + stageBox.width * 0.14, stageBox.y + stageBox.height * 0.5, {
      steps: 8,
    });
    await page.mouse.up();
    await page.waitForTimeout(260);
    const repairedMerge = await page.locator('#tm-1-v').innerText();
    expect(repairedMerge).not.toEqual(initialMerge);

    // Lens 02: switch to Game Art Stage, drag hero sprite, assert live silhouette telemetry updates & ARIA sync
    await page.getByRole('tab', { name: /02 · Game Art Stage/i }).click();
    await expect(page.locator('#overlay-game')).toBeVisible();
    await expect(page.locator('#panel-optical-specimen')).toHaveAttribute(
      'aria-labelledby',
      'tab-lens-game',
    );
    await page.waitForTimeout(300);

    await page.mouse.move(stageBox.x + stageBox.width * 0.63, stageBox.y + stageBox.height * 0.53);
    await page.mouse.down();
    await page.mouse.move(stageBox.x + stageBox.width * 0.24, stageBox.y + stageBox.height * 0.46, {
      steps: 10,
    });
    await page.mouse.up();
    await page.waitForTimeout(320);

    const clearingReadout = `${await page.locator('#tm-1-v').innerText()}|${await page.locator('#tm-2-v').innerText()}`;
    expect(clearingReadout).toMatch(/^\d+\.\d{3}\|\d+%$/);

    // Capture interactive Game Art Lens screenshot
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'landing-hero-game.png'),
      fullPage: false,
    });

    // Drag hero into shadow archway on right and assert live telemetry updates
    await page.mouse.move(stageBox.x + stageBox.width * 0.24, stageBox.y + stageBox.height * 0.46);
    await page.mouse.down();
    await page.mouse.move(stageBox.x + stageBox.width * 0.76, stageBox.y + stageBox.height * 0.55, {
      steps: 10,
    });
    await page.mouse.up();
    await page.waitForTimeout(320);

    const archReadout = `${await page.locator('#tm-1-v').innerText()}|${await page.locator('#tm-2-v').innerText()}`;
    expect(archReadout).not.toEqual(clearingReadout);

    // Lens 03: switch to Engine LUTs, verify mood switching & live Godot/Unity LUT strip canvases
    await page.getByRole('tab', { name: /03 · Engine LUTs/i }).click();
    await expect(page.locator('#overlay-lut')).toBeVisible();
    await expect(page.locator('#panel-optical-specimen')).toHaveAttribute(
      'aria-labelledby',
      'tab-lens-lut',
    );
    await page.getByRole('button', { name: /Rainy Neon/i }).click();
    await expect(page.locator('#tm-1-v')).toContainText('Rainy Neon Night');
    const stripWidths = await page.evaluate(() => ({
      godot: (document.getElementById('godot-strip-canvas') as HTMLCanvasElement).width,
      unity: (document.getElementById('unity-strip-canvas') as HTMLCanvasElement).width,
      swap: (document.getElementById('swap-strip-canvas') as HTMLCanvasElement).width,
    }));
    expect(stripWidths).toEqual({ godot: 256, unity: 256, swap: 8 });

    // CLI Tabs: verify dynamic aria-labelledby update
    await page.locator('#tab-cli-validate').click();
    await expect(page.locator('#panel-cli-output')).toHaveAttribute(
      'aria-labelledby',
      'tab-cli-validate',
    );
    await page.locator('#tab-cli-check').click();
    await expect(page.locator('#panel-cli-output')).toHaveAttribute(
      'aria-labelledby',
      'tab-cli-check',
    );

    // Live EN / 中文 / 日本語 100% complete i18n switcher
    await page.getByRole('tab', { name: /01 · Character Triage/i }).click();
    await page.getByRole('button', { name: '中文', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('先立明度骨架。');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('细化之前');
    await expect(page.locator('.spec-strip')).toContainText('< 8ms 探针');
    await expect(page.locator('#tm-1-k')).toContainText('等明度粘连率');
    await expect(page.locator('.solid-title')).toContainText('3D OKLAB 色域实体');

    // Assert Dual Labs <li> items are translated to Chinese
    const labItems = page.locator('.lab-checklist li');
    await expect(labItems).toHaveCount(8);
    for (let i = 0; i < 8; i++) {
      const txt = await labItems.nth(i).innerText();
      expect(txt, `Lab checklist item ${i} should contain Chinese`).toMatch(/[\u4e00-\u9fff]/);
    }

    // Assert Comparison <table> headers & body cells are translated to Chinese
    await expect(page.locator('.compare-table thead')).toContainText('对比维度');
    await expect(page.locator('.compare-table thead')).toContainText('云端 AI 评图应用');
    const compareRows = page.locator('.compare-table tbody tr');
    await expect(compareRows).toHaveCount(7);
    for (let i = 0; i < 7; i++) {
      const rowText = await compareRows.nth(i).innerText();
      expect(rowText, `Compare table row ${i} should contain Chinese`).toMatch(/[\u4e00-\u9fff]/);
    }

    // Assert Godot/Unity Green-Axis box & Export Matrix box are translated to Chinese
    await expect(page.locator('#cli')).toContainText('3D 横条 LUT 绿轴方向校验');
    await expect(page.locator('#cli')).toContainText('完整 DCC 与游戏引擎导出矩阵');
    await expect(page.locator('#cli-note')).toContainText('退出码');

    // Assert ALL 6 FAQ summaries AND answers are translated to Chinese (zero English paragraphs left)
    const faqItems = page.locator('.faq-item');
    await expect(faqItems).toHaveCount(6);
    for (let i = 0; i < 6; i++) {
      const summaryText = await faqItems.nth(i).locator('summary').innerText();
      const answerText = await faqItems.nth(i).locator('.faq-answer').textContent();
      expect(summaryText, `FAQ summary ${i + 1} should be Chinese`).toMatch(/[\u4e00-\u9fff]/);
      expect(answerText ?? '', `FAQ answer ${i + 1} should be Chinese`).toMatch(/[\u4e00-\u9fff]/);
      expect(answerText ?? '', `FAQ answer ${i + 1} should not stay English`).not.toContain(
        'Yes. All OKLab',
      );
    }

    // Reveal all sections & capture full Chinese landing screenshot
    await page.evaluate(async () => {
      const step = Math.max(350, Math.floor(window.innerHeight * 0.75));
      for (let y = 0; y <= document.body.scrollHeight; y += step) {
        window.scrollTo({ top: y, behavior: 'instant' });
        await new Promise((r) => setTimeout(r, 60));
      }
      window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' });
      await new Promise((r) => setTimeout(r, 100));
      window.scrollTo({ top: 0, behavior: 'instant' });
      await new Promise((r) => setTimeout(r, 300));
    });
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'landing-zh.png'),
      fullPage: true,
    });

    // Verify Japanese and roundtrip back to English
    await page.getByRole('button', { name: '日本語', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('まず明度を整える。');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('描き込む前に');
    await expect(page.locator('#faq')).toContainText('未公開の NDA ゲーム案件');
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Fix values first.');

    assertZeroErrors(errors);
  });

  test('8. Landing CTA Navigates Cleanly to Studio Workbench & Deep-Link Game Lab', async ({
    page,
  }) => {
    const errors = attachErrorTrackers(page);

    await page.goto('/');
    await page.getByRole('link', { name: /Open Studio Workbench/i }).click();
    await expect(page).toHaveURL(/\/studio\.html$/);
    await waitForMainStudioReady(page);
    await expect(page.getByText('60-30-10 Balance')).toBeVisible();

    // Also verify ?lab=game deep-link boots directly into Game Art Lab
    await page.goto('/studio.html?lab=game');
    await waitForMainStudioReady(page);
    await expect(page.getByRole('tab', { name: 'Game Art Lab' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    assertZeroErrors(errors);
  });
});
