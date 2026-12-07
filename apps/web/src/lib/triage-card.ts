/**
 * @module lib/triage-card
 * Generates high-resolution 9:16 (1080x1920 vertical mobile / Bilibili / Xiaohongshu)
 * and 16:9 (1920x1080 desktop / YouTube) "Color Triage Card" PNGs using Canvas2D.
 * Displays Before vs After previews, bold diagnostic stamps (e.g. CONTOUR MERGE,
 * CHROMA HIJACK), 60-30-10 proportion bar, and exact OKLab optical metrics.
 */

import type { DiagnosticReport, FlawType } from '@chromalint/pack-schema';
import type { ImageBuffer } from '../gl/ChromaRenderer';
import type { StudioLocale } from './byo-ai';

export type TriageCardAspect = '9:16' | '16:9';

export interface TriageCardStamp {
  code: string;
  severity: 'error' | 'warning' | 'info' | 'pass';
  flawType?: FlawType;
}

export interface TriageCardOptions {
  aspect: TriageCardAspect;
  before: ImageBuffer;
  after: ImageBuffer;
  report: DiagnosticReport;
  title?: string;
  stylePackName?: string;
  authorHandle?: string;
  locale?: StudioLocale;
}

export interface TriageCardResult {
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
  stamps: TriageCardStamp[];
}

const FLAW_STAMP_MAP: Record<FlawType, string> = {
  'contour-merge': 'CONTOUR MERGE',
  'value-flatness': 'VALUE FLAT',
  'chroma-hijack': 'CHROMA HIJACK',
  'focus-competition': 'FOCUS SPLIT',
  'balance-603010': '60-30-10 DRIFT',
  'shadow-dead-black': 'DEAD BLACK',
  'shadow-muddy': 'MUDDY SHADOW',
  'gamut-outlier': 'GAMUT OUTLIER',
  'silhouette-melt': 'SILHOUETTE MELT',
  'cvd-collision': 'CVD COLLISION',
  'lighting-incoherence': 'LIGHT MISMATCH',
};

/** Extract up to 4 prominent diagnostic stamps for a Triage Card header/overlay. */
export function extractDiagnosticStamps(report: DiagnosticReport): TriageCardStamp[] {
  if (report.issues.length === 0) {
    return [{ code: 'OPTICAL PASS', severity: 'pass' }];
  }

  const seen = new Set<string>();
  const stamps: TriageCardStamp[] = [];
  const sorted = [...report.issues].sort((a, b) => {
    const rank = { error: 0, warning: 1, info: 2 };
    return rank[a.severity] - rank[b.severity];
  });

  for (const issue of sorted) {
    const code = FLAW_STAMP_MAP[issue.flawType] ?? issue.flawType.toUpperCase();
    if (seen.has(code)) continue;
    seen.add(code);
    stamps.push({ code, severity: issue.severity, flawType: issue.flawType });
    if (stamps.length >= 4) break;
  }
  return stamps;
}

export function getTriageCardDimensions(aspect: TriageCardAspect): {
  width: number;
  height: number;
} {
  return aspect === '9:16'
    ? { width: 1080, height: 1920 }
    : { width: 1920, height: 1080 };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawImageBufferFitted(
  ctx: CanvasRenderingContext2D,
  buf: ImageBuffer,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  label: string,
): void {
  ctx.save();
  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 20);
  ctx.fillStyle = '#3A3A3A';
  ctx.fill();
  ctx.clip();

  if (buf.width > 0 && buf.height > 0 && typeof document !== 'undefined') {
    const tmp = document.createElement('canvas');
    tmp.width = buf.width;
    tmp.height = buf.height;
    const tCtx = tmp.getContext('2d');
    if (tCtx) {
      const imgData = tCtx.createImageData(buf.width, buf.height);
      imgData.data.set(buf.data);
      tCtx.putImageData(imgData, 0, 0);

      const scale = Math.min(boxW / buf.width, boxH / buf.height);
      const drawW = buf.width * scale;
      const drawH = buf.height * scale;
      const drawX = boxX + (boxW - drawW) * 0.5;
      const drawY = boxY + (boxH - drawH) * 0.5;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(tmp, drawX, drawY, drawW, drawH);
    }
  }

  // Corner pill label
  drawRoundedRect(ctx, boxX + 18, boxY + 18, 156, 42, 12);
  ctx.fillStyle = 'rgba(24, 24, 27, 0.84)';
  ctx.fill();
  ctx.fillStyle = '#ECECF1';
  ctx.font = '700 20px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, boxX + 36, boxY + 39);

  ctx.restore();

  // Subtle border
  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 20);
  ctx.strokeStyle = '#3F3F4A';
  ctx.lineWidth = 2;
  ctx.stroke();
}

/**
 * Renders a high-resolution Color Triage Card PNG (9:16 or 16:9) on Canvas2D.
 */
export async function generateTriageCard(options: TriageCardOptions): Promise<TriageCardResult> {
  if (typeof document === 'undefined') {
    throw new Error('generateTriageCard requires a browser Canvas2D environment.');
  }

  const { width, height } = getTriageCardDimensions(options.aspect);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to acquire 2D canvas context for Triage Card export.');
  }

  const { report } = options;
  const stamps = extractDiagnosticStamps(report);
  const locale = options.locale ?? 'en';
  const beforeLabel = locale === 'zh' ? '调整前 BEFORE' : locale === 'ja' ? '調整前 BEFORE' : 'BEFORE';
  const afterLabel = locale === 'zh' ? '调整后 AFTER' : locale === 'ja' ? '調整後 AFTER' : 'AFTER';

  // Studio background
  ctx.fillStyle = '#18181B';
  ctx.fillRect(0, 0, width, height);

  // Subtle top accent gradient line
  const grad = ctx.createLinearGradient(0, 0, width, 0);
  grad.addColorStop(0, '#F43F5E');
  grad.addColorStop(0.35, '#F59E0B');
  grad.addColorStop(0.7, '#22C55E');
  grad.addColorStop(1, '#38BDF8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, 8);

  const pad = options.aspect === '9:16' ? 56 : 64;

  // Header
  ctx.fillStyle = '#38BDF8';
  ctx.font = '800 26px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText('CHROMALINT COLOR TRIAGE', pad, pad);

  ctx.fillStyle = '#ECECF1';
  ctx.font = options.aspect === '9:16' ? '800 44px Inter, system-ui, sans-serif' : '800 40px Inter, system-ui, sans-serif';
  const cardTitle = options.title || report.source.label || 'Color Triage Snapshot';
  ctx.fillText(cardTitle.slice(0, 42), pad, pad + 38);

  ctx.fillStyle = '#A1A1AA';
  ctx.font = '500 22px Inter, system-ui, sans-serif';
  const subText = `${options.stylePackName || report.stylePackId}  •  ${report.mode.toUpperCase()} LAB${options.authorHandle ? `  •  ${options.authorHandle}` : ''}`;
  ctx.fillText(subText, pad, pad + 92);

  // Score Badge on top right
  const badgeW = 190;
  const badgeH = 96;
  const badgeX = width - pad - badgeW;
  const badgeY = pad + 8;
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 18);
  ctx.fillStyle = '#222226';
  ctx.fill();
  ctx.strokeStyle = report.summary.passed ? '#22C55E' : '#F59E0B';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = report.summary.passed ? '#4ADE80' : '#FBBF24';
  ctx.font = '800 44px JetBrains Mono, monospace';
  ctx.fillText(`${Math.round(report.summary.overallScore)}`, badgeX + 24, badgeY + 20);
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '700 20px Inter, system-ui, sans-serif';
  ctx.fillText(`/ 100  (${report.summary.grade})`, badgeX + 94, badgeY + 38);

  // Diagnostic Stamps Row
  const stampY = pad + 136;
  let stampX = pad;
  for (const st of stamps) {
    ctx.font = '800 20px JetBrains Mono, monospace';
    const textW = ctx.measureText(st.code).width;
    const pillW = textW + 40;
    const pillH = 44;
    if (stampX + pillW > width - pad) break;

    drawRoundedRect(ctx, stampX, stampY, pillW, pillH, 10);
    const fill =
      st.severity === 'error'
        ? 'rgba(239, 68, 68, 0.22)'
        : st.severity === 'warning'
          ? 'rgba(245, 158, 11, 0.22)'
          : st.severity === 'pass'
            ? 'rgba(34, 197, 94, 0.22)'
            : 'rgba(56, 189, 248, 0.22)';
    const stroke =
      st.severity === 'error'
        ? '#EF4444'
        : st.severity === 'warning'
          ? '#F59E0B'
          : st.severity === 'pass'
            ? '#22C55E'
            : '#38BDF8';
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#ECECF1';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.code, stampX + 20, stampY + pillH * 0.5);
    stampX += pillW + 14;
  }

  // Before / After Image Panels
  const imgTop = stampY + 68;
  if (options.aspect === '9:16') {
    const panelW = width - pad * 2;
    const panelH = 540;
    drawImageBufferFitted(ctx, options.before, pad, imgTop, panelW, panelH, beforeLabel);
    drawImageBufferFitted(ctx, options.after, pad, imgTop + panelH + 26, panelW, panelH, afterLabel);
  } else {
    const gap = 28;
    const panelW = (width - pad * 2 - gap) * 0.5;
    const panelH = 520;
    drawImageBufferFitted(ctx, options.before, pad, imgTop, panelW, panelH, beforeLabel);
    drawImageBufferFitted(ctx, options.after, pad + panelW + gap, imgTop, panelW, panelH, afterLabel);
  }

  // Bottom Optical Telemetry & 60-30-10 Bar
  const footerTop = options.aspect === '9:16' ? imgTop + 540 * 2 + 64 : imgTop + 556;
  const contentW = width - pad * 2;

  // 60-30-10 Proportion Bar
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '700 20px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText('60-30-10 PERCEPTUAL BALANCE', pad, footerTop);

  const barY = footerTop + 34;
  const barH = 44;
  const swatches = report.palette.slice(0, 5);
  const totalRatio = swatches.reduce((acc, s) => acc + s.areaRatio, 0) || 1;
  let curX = pad;
  ctx.save();
  drawRoundedRect(ctx, pad, barY, contentW, barH, 12);
  ctx.clip();
  for (const sw of swatches) {
    const segW = (sw.areaRatio / totalRatio) * contentW;
    ctx.fillStyle = sw.hex;
    ctx.fillRect(curX, barY, Math.max(2, segW), barH);
    curX += segW;
  }
  ctx.restore();

  // Metrics Grid
  const m = report.metrics;
  const metricItems: Array<{ label: string; value: string }> = [
    { label: 'VALUE η', value: m.value.eta.toFixed(2) },
    { label: 'CONTOUR MERGE', value: `${(m.value.contourMergeRatio * 100).toFixed(1)}%` },
    { label: 'FOCUS FCI', value: m.saliency.fci.toFixed(2) },
    { label: '60-30-10 Δ', value: `${(m.balance.deviation603010 * 100).toFixed(1)}%` },
    { label: 'SHADOW SHIFT', value: `${m.shadows.avgHueShiftDegPerL.toFixed(0)}°/L` },
  ];
  if (m.silhouette) {
    metricItems.push({
      label: 'SILHOUETTE ΔL',
      value: m.silhouette.deltaLSilhouette.toFixed(2),
    });
  } else {
    metricItems.push({
      label: 'GAMUT AREA',
      value: `${(m.gamut.gamutAreaRatio * 100).toFixed(0)}%`,
    });
  }

  const metricsY = barY + 68;
  const cols = options.aspect === '9:16' ? 3 : 6;
  const cellGap = 16;
  const cellW = (contentW - cellGap * (cols - 1)) / cols;
  const cellH = 92;

  metricItems.forEach((item, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = pad + col * (cellW + cellGap);
    const y = metricsY + row * (cellH + cellGap);

    drawRoundedRect(ctx, x, y, cellW, cellH, 14);
    ctx.fillStyle = '#222226';
    ctx.fill();
    ctx.strokeStyle = '#383842';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#A1A1AA';
    ctx.font = '700 16px Inter, system-ui, sans-serif';
    ctx.fillText(item.label, x + 18, y + 18);

    ctx.fillStyle = '#ECECF1';
    ctx.font = '800 30px JetBrains Mono, monospace';
    ctx.fillText(item.value, x + 18, y + 46);
  });

  // Watermark footer
  ctx.fillStyle = '#71717A';
  ctx.font = '500 18px JetBrains Mono, monospace';
  ctx.fillText(
    'ChromaLint • Local-First OKLab Color Triage • 100% Offline Apache-2.0',
    pad,
    height - pad + 10,
  );

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Failed to encode Triage Card PNG blob'));
    }, 'image/png');
  });

  return { blob, dataUrl, width, height, stamps };
}
