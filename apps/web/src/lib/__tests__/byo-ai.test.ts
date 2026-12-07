import { describe, expect, it, vi } from 'vitest';
import type { DiagnosticReport } from '@chromalint/pack-schema';
import {
  DEFAULT_BYO_AI_CONFIG,
  PrivacyGuardError,
  buildSanitizedCritiquePrompt,
  clearByoAiKey,
  generateOfflineCritique,
  loadByoAiKey,
  requestAiCritique,
  saveByoAiKey,
  validateSanitizedReportPayload,
} from '../byo-ai';

function makeValidReport(): DiagnosticReport {
  return {
    schemaVersion: '1.0.0',
    generatedAt: '2026-12-07T04:00:00.000Z',
    toolVersion: '0.1.0',
    privacyMode: 'sanitized-json-only',
    containsRawPixels: false,
    mode: 'character',
    stylePackId: 'ghibli-daylight',
    source: {
      label: 'hero-bust.png',
      width: 512,
      height: 512,
      analysisWidth: 512,
      analysisHeight: 512,
      hasBackgroundLayer: false,
      hasMaskAtlas: false,
    },
    summary: {
      overallScore: 68,
      grade: 'C',
      passed: false,
      errorCount: 1,
      warningCount: 1,
      infoCount: 0,
    },
    metrics: {
      value: {
        eta: 0.58,
        thresholds: [0.32, 0.68],
        bandAreas: [0.35, 0.4, 0.25],
        contourMergeRatio: 0.14,
      },
      saliency: {
        fci: 0.62,
        highChromaRatio: 0.18,
        focalHotspotCount: 3,
      },
      balance: {
        ratios: [0.52, 0.31, 0.17],
        deviation603010: 0.14,
        dominanceGap: 0.21,
        clusterCount: 6,
      },
      shadows: {
        avgHueShiftDegPerL: 8.5,
        chromaDropRatio: 0.48,
        muddyRatio: 0.22,
      },
      gamut: {
        gamutAreaRatio: 0.34,
        bestHarmony: 'complementary',
        primaryHueDeg: 215,
        harmonyFitScore: 0.78,
        outlierRatio: 0.08,
      },
    },
    issues: [
      {
        id: 'char-contour-1',
        ruleId: 'character.contour-merge',
        flawType: 'contour-merge',
        severity: 'error',
        title: 'Equal-Luminance Hair & Collar Merge',
        message: 'Hair and collar share identical OKLab lightness L=0.28.',
        suggestion: 'Lift collar lightness by +0.14 L to separate the silhouette.',
        metricValue: 0.14,
        threshold: 0.06,
        pins: [{ x: 0.5, y: 0.58, radius: 0.08, label: 'Hair/Collar Seam' }],
      },
    ],
    palette: [
      {
        hex: '#2E3B59',
        oklch: { L: 0.36, C: 0.07, h: 255 },
        areaRatio: 0.52,
        role: 'dominant',
      },
      {
        hex: '#D4A582',
        oklch: { L: 0.75, C: 0.08, h: 62 },
        areaRatio: 0.31,
        role: 'secondary',
      },
    ],
  };
}

describe('byo-ai sanitized JSON privacy guard & critique client', () => {
  it('accepts valid schema-compliant pixel-free DiagnosticReport', () => {
    const report = makeValidReport();
    const verified = validateSanitizedReportPayload(report);
    expect(verified.containsRawPixels).toBe(false);
    expect(verified.privacyMode).toBe('sanitized-json-only');
  });

  it('blocks payloads with containsRawPixels=true or extra raw pixel fields', () => {
    const withRawFlag = { ...makeValidReport(), containsRawPixels: true };
    expect(() => validateSanitizedReportPayload(withRawFlag)).toThrow(PrivacyGuardError);

    const withPixelArray = { ...makeValidReport(), rawPixels: [255, 0, 0, 255] };
    expect(() => validateSanitizedReportPayload(withPixelArray)).toThrow(PrivacyGuardError);
  });

  it('blocks payloads attempting to smuggle data:image base64 URIs inside string fields', () => {
    const report = makeValidReport();
    report.source.label = 'data:image/png;base64,iVBORw0KGgo=';
    expect(() => validateSanitizedReportPayload(report)).toThrow(PrivacyGuardError);
  });

  it('produces localized deterministic offline critique with zero network calls', async () => {
    const fetchSpy = vi.fn();
    const report = makeValidReport();

    const en = await requestAiCritique(
      report,
      { ...DEFAULT_BYO_AI_CONFIG, provider: 'openai', apiKey: '', locale: 'en' },
      { fetchImpl: fetchSpy as unknown as typeof fetch },
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(en.provider).toBe('offline');
    expect(en.sanitizedJsonVerified).toBe(true);
    expect(en.summary).toContain('68/100');

    const zh = generateOfflineCritique(report, 'zh');
    expect(zh.summary).toContain('离线光学诊断完成');

    const ja = generateOfflineCritique(report, 'ja');
    expect(ja.summary).toContain('オフライン光学診断完了');
  });

  it('dispatches sanitized-only JSON payload to OpenAI-compatible endpoint when API key is set', async () => {
    const report = makeValidReport();
    const capturedBodies: string[] = [];
    const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBodies.push(String(init?.body ?? ''));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content:
                  'Collar and hair merge at L=0.28.\n- Lift collar lightness +0.14\n- Cool shadow hue shift',
              },
            },
          ],
        }),
      } as unknown as Response;
    });

    const result = await requestAiCritique(
      report,
      {
        ...DEFAULT_BYO_AI_CONFIG,
        provider: 'openai',
        apiKey: 'sk-test-local-only',
        rememberKey: false,
        locale: 'en',
      },
      { fetchImpl: mockFetch as unknown as typeof fetch },
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(capturedBodies[0]).toContain('sanitized-json-only');
    expect(capturedBodies[0]).not.toContain('data:image/');
    expect(result.provider).toBe('openai');
    expect(result.bulletActions.length).toBeGreaterThanOrEqual(2);

    const prompt = buildSanitizedCritiquePrompt(report, 'en');
    expect(prompt.user).toContain('"containsRawPixels":false');
  });

  it('keeps API keys in session memory when rememberKey=false', () => {
    saveByoAiKey('claude', 'secret-session-key', false);
    expect(loadByoAiKey('claude')).toBe('secret-session-key');
    clearByoAiKey('claude');
    expect(loadByoAiKey('claude')).toBe('');
  });
});
