/**
 * @module lib/byo-ai
 * Optional Bring-Your-Own-AI critique client supporting OpenAI-compatible,
 * Gemini, Claude, and local Ollama endpoints — plus a built-in deterministic
 * offline coach when no API key is configured.
 *
 * PRIVACY GUARANTEE:
 * - Enforces Sanitized JSON-Only Mode via `DiagnosticReportSchema`
 *   (`privacyMode: "sanitized-json-only"`, `containsRawPixels: false`).
 * - Rejects any payload containing raw pixel arrays or base64 data URIs.
 * - API keys are kept strictly in session memory (`rememberKey: false` default)
 *   or browser `localStorage` when opted in by the user.
 */

import { DiagnosticReportSchema, type DiagnosticReport } from '@chromalint/pack-schema';

export type ByoAiProvider = 'offline' | 'openai' | 'gemini' | 'claude' | 'ollama';
export type StudioLocale = 'zh' | 'en' | 'ja';

export interface ByoAiConfig {
  provider: ByoAiProvider;
  /** Optional custom base URL (e.g. `http://localhost:11434` for Ollama or proxy URL). */
  baseUrl?: string;
  /** Model ID (e.g. `gpt-4o-mini`, `gemini-2.0-flash`, `claude-3-5-sonnet-latest`, `llama3.2`). */
  model?: string;
  /** API key — stored only in session memory unless `rememberKey` is explicitly `true`. */
  apiKey?: string;
  /** Defaults to `false` (session memory only). */
  rememberKey: boolean;
  /** Enforced sanitized JSON-only transmission mode. */
  sanitizedJsonOnly: true;
  locale: StudioLocale;
}

export interface AiCritiqueResult {
  provider: ByoAiProvider;
  sanitizedJsonVerified: true;
  summary: string;
  bulletActions: string[];
  rawText: string;
  generatedAt: string;
}

export class PrivacyGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PrivacyGuardError';
  }
}

const KEY_STORAGE_PREFIX = 'chromalint:byo-ai:key:';
const sessionKeys = new Map<ByoAiProvider, string>();

export const DEFAULT_BYO_AI_CONFIG: ByoAiConfig = {
  provider: 'offline',
  model: '',
  baseUrl: '',
  apiKey: '',
  rememberKey: false,
  sanitizedJsonOnly: true,
  locale: 'en',
};

export function saveByoAiKey(provider: ByoAiProvider, apiKey: string, rememberKey: boolean): void {
  if (!apiKey) {
    clearByoAiKey(provider);
    return;
  }
  sessionKeys.set(provider, apiKey);
  if (typeof localStorage !== 'undefined') {
    if (rememberKey) {
      localStorage.setItem(`${KEY_STORAGE_PREFIX}${provider}`, apiKey);
    } else {
      localStorage.removeItem(`${KEY_STORAGE_PREFIX}${provider}`);
    }
  }
}

export function loadByoAiKey(provider: ByoAiProvider): string {
  const inMem = sessionKeys.get(provider);
  if (inMem) return inMem;
  if (typeof localStorage !== 'undefined') {
    return localStorage.getItem(`${KEY_STORAGE_PREFIX}${provider}`) ?? '';
  }
  return '';
}

export function clearByoAiKey(provider: ByoAiProvider): void {
  sessionKeys.delete(provider);
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(`${KEY_STORAGE_PREFIX}${provider}`);
  }
}

/**
 * Strictly validates that an outgoing critique payload is a schema-valid
 * `DiagnosticReport` containing ZERO raw pixels, ZERO base64 data URIs, and
 * `containsRawPixels === false`. Throws `PrivacyGuardError` on any violation.
 */
export function validateSanitizedReportPayload(candidate: unknown): DiagnosticReport {
  const parsed = DiagnosticReportSchema.safeParse(candidate);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new PrivacyGuardError(
      `Blocked unsanitized payload: failed DiagnosticReportSchema validation (${first?.path.join('.') || 'root'}: ${first?.message || 'invalid'}).`,
    );
  }

  const report = parsed.data;
  if (report.containsRawPixels !== false || report.privacyMode !== 'sanitized-json-only') {
    throw new PrivacyGuardError(
      'Blocked payload: ChromaLint BYO AI requires privacyMode="sanitized-json-only" and containsRawPixels=false.',
    );
  }

  // Secondary defense-in-depth scan: ensure no serialized field sneaks in a data:image URI
  const serialized = JSON.stringify(report);
  if (/data:image\//i.test(serialized)) {
    throw new PrivacyGuardError(
      'Blocked payload: detected embedded data:image URI inside sanitized JSON report.',
    );
  }

  return report;
}

/** Build the compact, sanitized JSON-only coaching prompt for external or local LLMs. */
export function buildSanitizedCritiquePrompt(
  report: DiagnosticReport,
  locale: StudioLocale = 'en',
): { system: string; user: string } {
  const verified = validateSanitizedReportPayload(report);
  const langInstruction =
    locale === 'zh'
      ? 'Respond concisely in Simplified Chinese (简体中文).'
      : locale === 'ja'
        ? 'Respond concisely in Japanese (日本語).'
        : 'Respond concisely in English.';

  const system = [
    'You are an objective 2D character & game art optical color triage coach for ChromaLint.',
    'You ONLY receive sanitized OKLab/OKLCH numerical metrics and swatch hex codes (zero raw artwork pixels).',
    'Never invent aesthetic judgments — tie every recommendation strictly to the measured optical metrics and the active style reference.',
    'Output a 2-sentence diagnosis followed by 3–4 concise bulleted slider actions.',
    langInstruction,
  ].join(' ');

  const user = `Analyze this sanitized ChromaLint DiagnosticReport JSON:\n${JSON.stringify(verified)}`;
  return { system, user };
}

/**
 * Built-in 100% deterministic offline optical critique generator.
 * Runs locally with zero network requests whenever no API key is configured.
 */
export function generateOfflineCritique(
  report: DiagnosticReport,
  locale: StudioLocale = 'en',
): AiCritiqueResult {
  const verified = validateSanitizedReportPayload(report);
  const m = verified.metrics;
  const actions: string[] = [];

  for (const issue of verified.issues.slice(0, 4)) {
    if (locale === 'zh') {
      actions.push(`[${issue.severity.toUpperCase()}] ${issue.title}：${issue.suggestion}`);
    } else if (locale === 'ja') {
      actions.push(`[${issue.severity.toUpperCase()}] ${issue.title}：${issue.suggestion}`);
    } else {
      actions.push(`[${issue.severity.toUpperCase()}] ${issue.title}: ${issue.suggestion}`);
    }
  }

  if (actions.length === 0) {
    if (locale === 'zh') {
      actions.push('当前明度分组、主次色比例与阴影色相偏移均符合所选风格参考范围，可直接导出色板或 3D LUT。');
    } else if (locale === 'ja') {
      actions.push('明度グループ・60-30-10比率・影の色相シフトは選択スタイルの基準内です。パレットや3D LUTの書き出しが可能です。');
    } else {
      actions.push('All measured value grouping, 60-30-10 balance, and shadow metrics align with the active style reference. Ready for swatch or LUT export.');
    }
  }

  const summary =
    locale === 'zh'
      ? `离线光学诊断完成（综合评分 ${verified.summary.overallScore}/100，等级 ${verified.summary.grade}）：明度分组 η=${m.value.eta.toFixed(2)}，等明度粘连 ${(m.value.contourMergeRatio * 100).toFixed(1)}%，焦点竞争指数 FCI=${m.saliency.fci.toFixed(2)}，60-30-10 偏差 ${(m.balance.deviation603010 * 100).toFixed(1)}%。`
      : locale === 'ja'
        ? `オフライン光学診断完了（スコア ${verified.summary.overallScore}/100、ランク ${verified.summary.grade}）：明度分離 η=${m.value.eta.toFixed(2)}、等明度輪郭融合 ${(m.value.contourMergeRatio * 100).toFixed(1)}%、焦点競合指数 FCI=${m.saliency.fci.toFixed(2)}、60-30-10 偏差 ${(m.balance.deviation603010 * 100).toFixed(1)}%。`
        : `Offline optical triage complete (Score ${verified.summary.overallScore}/100, Grade ${verified.summary.grade}): Value η=${m.value.eta.toFixed(2)}, Contour Merge ${(m.value.contourMergeRatio * 100).toFixed(1)}%, Focus Competition FCI=${m.saliency.fci.toFixed(2)}, 60-30-10 deviation ${(m.balance.deviation603010 * 100).toFixed(1)}%.`;

  const rawText = `${summary}\n\n${actions.map((a) => `- ${a}`).join('\n')}`;
  return {
    provider: 'offline',
    sanitizedJsonVerified: true,
    summary,
    bulletActions: actions,
    rawText,
    generatedAt: new Date().toISOString(),
  };
}

function parseCritiqueText(provider: ByoAiProvider, rawText: string): AiCritiqueResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const bullets = lines
    .filter((l) => /^[-*•\d.]/.test(l))
    .map((l) => l.replace(/^[-*•]\s*|\d+\.\s*/, ''));
  const summaryLines = lines.filter((l) => !/^[-*•\d.]/.test(l));
  const summary = summaryLines.slice(0, 2).join(' ') || rawText.slice(0, 220);

  return {
    provider,
    sanitizedJsonVerified: true,
    summary,
    bulletActions: bullets.length > 0 ? bullets : [rawText],
    rawText,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Sends a strictly validated, pixel-free `DiagnosticReport` to the user-configured
 * BYO AI provider (OpenAI-compatible, Gemini, Claude, or local Ollama), or falls back
 * to the deterministic offline coach when no API key is configured.
 */
export async function requestAiCritique(
  report: unknown,
  config: ByoAiConfig,
  options?: { fetchImpl?: typeof fetch; signal?: AbortSignal },
): Promise<AiCritiqueResult> {
  // Always enforce schema & pixel-free validation first!
  const verified = validateSanitizedReportPayload(report);

  const apiKey = (config.apiKey || loadByoAiKey(config.provider)).trim();
  if (config.provider === 'offline' || (config.provider !== 'ollama' && !apiKey)) {
    return generateOfflineCritique(verified, config.locale);
  }

  const fetchFn = options?.fetchImpl ?? fetch;
  const { system, user } = buildSanitizedCritiquePrompt(verified, config.locale);

  if (config.provider === 'openai') {
    const baseUrl = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const model = config.model || 'gpt-4o-mini';
    const res = await fetchFn(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal: options?.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });
    if (!res.ok) throw new Error(`OpenAI-compatible endpoint failed (${res.status})`);
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = json.choices?.[0]?.message?.content?.trim() || '';
    return parseCritiqueText('openai', text);
  }

  if (config.provider === 'gemini') {
    const model = config.model || 'gemini-2.0-flash';
    const baseUrl = (
      config.baseUrl || 'https://generativelanguage.googleapis.com/v1beta'
    ).replace(/\/+$/, '');
    const res = await fetchFn(
      `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        signal: options?.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
        }),
      },
    );
    if (!res.ok) throw new Error(`Gemini endpoint failed (${res.status})`);
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
    return parseCritiqueText('gemini', text);
  }

  if (config.provider === 'claude') {
    const baseUrl = (config.baseUrl || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
    const model = config.model || 'claude-3-5-sonnet-latest';
    const res = await fetchFn(`${baseUrl}/messages`, {
      method: 'POST',
      signal: options?.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 600,
        system,
        messages: [{ role: 'user', content: user }],
      }),
    });
    if (!res.ok) throw new Error(`Claude endpoint failed (${res.status})`);
    const json = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const text =
      json.content
        ?.filter((c) => c.type === 'text' && c.text)
        .map((c) => c.text)
        .join('\n')
        .trim() || '';
    return parseCritiqueText('claude', text);
  }

  // Local Ollama endpoint
  const baseUrl = (config.baseUrl || 'http://localhost:11434').replace(/\/+$/, '');
  const model = config.model || 'llama3.2';
  const res = await fetchFn(`${baseUrl}/api/chat`, {
    method: 'POST',
    signal: options?.signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Ollama endpoint failed (${res.status})`);
  const json = (await res.json()) as { message?: { content?: string } };
  const text = json.message?.content?.trim() || '';
  return parseCritiqueText('ollama', text);
}
