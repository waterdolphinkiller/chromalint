import type { DiagnosticReport } from '@chromalint/pack-schema';

export interface PackValidationEntry {
  file: string;
  kind: string;
  ok: boolean;
  errors: Array<{ path: string; code: string; message: string }>;
}

const USE_COLOR =
  typeof process !== 'undefined' &&
  !process.env['NO_COLOR'] &&
  Boolean(process.stdout?.isTTY);

function ansi(code: string, text: string): string {
  return USE_COLOR ? `\x1b[${code}m${text}\x1b[0m` : text;
}

function severityTag(severity: 'error' | 'warning' | 'info'): string {
  if (severity === 'error') return ansi('31;1', 'ERROR');
  if (severity === 'warning') return ansi('33;1', 'WARN ');
  return ansi('36;1', 'INFO ');
}

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

/** Render a single DiagnosticReport as a clean human-readable terminal triage summary. */
export function formatTextReport(report: DiagnosticReport): string {
  const lines: string[] = [];
  const headerStatus = report.summary.passed
    ? ansi('32;1', 'PASS')
    : ansi('31;1', 'FAIL');

  lines.push(
    `${ansi('1', 'ChromaLint')} [${headerStatus}] ${report.source.label} (${report.mode} | pack: ${report.stylePackId})`,
  );
  lines.push(
    `  Alignment Score: ${report.summary.overallScore}/100 (Grade ${report.summary.grade}) | ` +
      `Errors: ${report.summary.errorCount}, Warnings: ${report.summary.warningCount}, Info: ${report.summary.infoCount}`,
  );
  lines.push(
    `  Value: eta=${report.metrics.value.eta.toFixed(3)}, merge=${pct(report.metrics.value.contourMergeRatio)} | ` +
      `Saliency: FCI=${report.metrics.saliency.fci.toFixed(2)}, highChroma=${pct(report.metrics.saliency.highChromaRatio)}, peaks=${report.metrics.saliency.focalHotspotCount}`,
  );
  lines.push(
    `  Balance: 60/30/10 dev=${report.metrics.balance.deviation603010.toFixed(3)} | ` +
      `Shadows: hueShift=${report.metrics.shadows.avgHueShiftDegPerL.toFixed(1)} deg/L, muddy=${pct(report.metrics.shadows.muddyRatio)}` +
      (report.metrics.shadows.lightingCoherence !== undefined
        ? `, R_coh=${report.metrics.shadows.lightingCoherence.toFixed(2)}`
        : ''),
  );
  lines.push(
    `  Gamut: area=${pct(report.metrics.gamut.gamutAreaRatio)}, harmony=${report.metrics.gamut.bestHarmony} (${report.metrics.gamut.primaryHueDeg.toFixed(0)}°), outliers=${pct(report.metrics.gamut.outlierRatio)}`,
  );

  if (report.metrics.silhouette) {
    const s = report.metrics.silhouette;
    lines.push(
      `  Silhouette: deltaL=${s.deltaLSilhouette.toFixed(3)}, melt=${pct(s.meltPerimeterRatio)}, minCvdDeltaE=${s.minCvdDeltaE.toFixed(3)}`,
    );
  }

  if (report.issues.length === 0) {
    lines.push('  Issues: None (within selected style reference thresholds).');
  } else {
    lines.push('  Issues:');
    for (const issue of report.issues) {
      const firstPin = issue.pins[0]
        ? ` @(${issue.pins[0].x.toFixed(2)}, ${issue.pins[0].y.toFixed(2)})`
        : '';
      lines.push(`    - [${severityTag(issue.severity)}] (${issue.flawType}) ${issue.title}${firstPin}`);
      lines.push(`      ${issue.message}`);
      lines.push(`      Fix: ${issue.suggestion}`);
    }
  }

  return lines.join('\n');
}

/** Render a single DiagnosticReport as GitHub-flavored Markdown (ideal for CI PR comments). */
export function formatMarkdownReport(report: DiagnosticReport): string {
  const lines: string[] = [];
  const badge = report.summary.passed ? 'PASS' : 'FAIL';
  lines.push(`## ChromaLint Triage Report — \`${report.source.label}\` (${badge})`);
  lines.push('');
  lines.push(
    `- **Mode**: \`${report.mode}\` | **Style Reference**: \`${report.stylePackId}\` | **Alignment**: **${report.summary.overallScore}/100** (Grade \`${report.summary.grade}\`)`,
  );
  lines.push(
    `- **Privacy**: \`${report.privacyMode}\` (\`containsRawPixels: false\`) | **Findings**: ${report.summary.errorCount} error(s), ${report.summary.warningCount} warning(s), ${report.summary.infoCount} info`,
  );
  lines.push('');
  lines.push('### Optical Metrics');
  lines.push('');
  lines.push('| Metric | Value |');
  lines.push('| :--- | :--- |');
  lines.push(`| Value Grouping (\`eta\`) | \`${report.metrics.value.eta.toFixed(3)}\` |`);
  lines.push(`| Contour Merge Ratio | \`${pct(report.metrics.value.contourMergeRatio)}\` |`);
  lines.push(`| Focus Competition (\`FCI\`) | \`${report.metrics.saliency.fci.toFixed(2)}\` (${report.metrics.saliency.focalHotspotCount} peaks) |`);
  lines.push(`| High-Chroma Coverage | \`${pct(report.metrics.saliency.highChromaRatio)}\` |`);
  lines.push(`| 60-30-10 Deviation | \`${report.metrics.balance.deviation603010.toFixed(3)}\` |`);
  lines.push(`| Shadow Hue-Shift Velocity | \`${report.metrics.shadows.avgHueShiftDegPerL.toFixed(1)} deg/L\` |`);
  lines.push(`| Shadow Muddiness Ratio | \`${pct(report.metrics.shadows.muddyRatio)}\` |`);
  if (report.metrics.shadows.lightingCoherence !== undefined) {
    lines.push(
      `| Lighting Coherence (\`R_coh\`) | \`${report.metrics.shadows.lightingCoherence.toFixed(3)}\` |`,
    );
  }
  lines.push(
    `| Gamut Area / Harmony | \`${pct(report.metrics.gamut.gamutAreaRatio)}\` (\`${report.metrics.gamut.bestHarmony}\`, outliers \`${pct(report.metrics.gamut.outlierRatio)}\`) |`,
  );
  if (report.metrics.silhouette) {
    const s = report.metrics.silhouette;
    lines.push(
      `| Silhouette Separation (\`ΔL\`) | \`${s.deltaLSilhouette.toFixed(3)}\` (melt \`${pct(s.meltPerimeterRatio)}\`, CVD ΔE \`${s.minCvdDeltaE.toFixed(3)}\`) |`,
    );
  }

  lines.push('');
  lines.push('### Diagnostic Findings');
  lines.push('');
  if (report.issues.length === 0) {
    lines.push('_No deviations detected against the selected style reference._');
  } else {
    lines.push('| Severity | Flaw | Pin | Details & Suggestion |');
    lines.push('| :--- | :--- | :--- | :--- |');
    for (const issue of report.issues) {
      const pinStr = issue.pins[0]
        ? `\`(${issue.pins[0].x.toFixed(2)}, ${issue.pins[0].y.toFixed(2)})\``
        : '—';
      const detail = `${issue.message} **Fix:** ${issue.suggestion}`.replace(/\|/g, '\\|');
      lines.push(`| **${issue.severity.toUpperCase()}** | \`${issue.flawType}\` | ${pinStr} | ${detail} |`);
    }
  }

  return lines.join('\n');
}

/** Render one or more DiagnosticReports in the requested format (`text`, `json`, or `markdown`). */
export function formatCheckOutput(
  reports: DiagnosticReport[],
  format: 'text' | 'json' | 'markdown',
  isBatch: boolean,
): string {
  if (format === 'json') {
    if (!isBatch && reports.length === 1) {
      return `${JSON.stringify(reports[0], null, 2)}\n`;
    }
    const batchPayload = {
      schemaVersion: '1.0.0',
      privacyMode: 'sanitized-json-only',
      containsRawPixels: false,
      count: reports.length,
      passed: reports.every((r) => r.summary.passed),
      reports,
    };
    return `${JSON.stringify(batchPayload, null, 2)}\n`;
  }

  if (format === 'markdown') {
    return `${reports.map((r) => formatMarkdownReport(r)).join('\n\n---\n\n')}\n`;
  }

  const body = reports.map((r) => formatTextReport(r)).join('\n\n');
  if (reports.length > 1) {
    const passedCount = reports.filter((r) => r.summary.passed).length;
    return `${body}\n\nSummary: ${passedCount}/${reports.length} asset(s) passed style reference checks.\n`;
  }
  return `${body}\n`;
}

/** Format pack validation entries in text or JSON format. */
export function formatValidationOutput(
  entries: PackValidationEntry[],
  format: 'text' | 'json',
): string {
  if (format === 'json') {
    return `${JSON.stringify(
      {
        valid: entries.every((e) => e.ok),
        total: entries.length,
        passed: entries.filter((e) => e.ok).length,
        failed: entries.filter((e) => !e.ok).length,
        results: entries,
      },
      null,
      2,
    )}\n`;
  }

  const lines: string[] = [];
  for (const entry of entries) {
    const tag = entry.ok ? ansi('32;1', 'VALID  ') : ansi('31;1', 'INVALID');
    lines.push(`[${tag}] (${entry.kind}) ${entry.file}`);
    if (!entry.ok) {
      for (const err of entry.errors) {
        lines.push(`    - ${err.path}: ${err.message}`);
      }
    }
  }
  const passCount = entries.filter((e) => e.ok).length;
  lines.push(`\nValidated ${entries.length} pack file(s): ${passCount} valid, ${entries.length - passCount} invalid.`);
  return `${lines.join('\n')}\n`;
}
