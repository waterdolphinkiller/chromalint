/// <reference lib="webworker" />
/**
 * @module workers/diagnostic.worker
 * Off-main-thread Web Worker executing `@chromalint/rule-engine` diagnostics
 * and `<8ms` live Game Art silhouette drag evaluation.
 */

import { rgbaToOklabField, type OklabField, type SpritePlacement } from '@chromalint/color-core';
import type { StyleRulePack } from '@chromalint/pack-schema';
import {
  evaluateLiveSilhouette,
  runDiagnostics,
  type DiagnosticInput,
  type DiagnosticRunResult,
  type LiveSilhouetteEvaluation,
} from '@chromalint/rule-engine';

export type DiagnosticWorkerRequest =
  | {
      type: 'analyze';
      requestId: number;
      input: DiagnosticInput;
    }
  | {
      type: 'set-background';
      requestId: number;
      rgba: Uint8ClampedArray | Uint8Array;
      width: number;
      height: number;
    }
  | {
      type: 'live-silhouette';
      requestId: number;
      fgRgba: Uint8ClampedArray | Uint8Array;
      fgWidth: number;
      fgHeight: number;
      placement: SpritePlacement;
      stylePack?: StyleRulePack;
    };

export type DiagnosticWorkerResponse =
  | {
      type: 'analyze-result';
      requestId: number;
      result: DiagnosticRunResult;
    }
  | {
      type: 'background-ready';
      requestId: number;
      width: number;
      height: number;
    }
  | {
      type: 'live-silhouette-result';
      requestId: number;
      result: LiveSilhouetteEvaluation;
    }
  | {
      type: 'error';
      requestId: number;
      message: string;
    };

let cachedBgField: OklabField | null = null;

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (event: MessageEvent<DiagnosticWorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'analyze') {
      const result = runDiagnostics(msg.input);
      const response: DiagnosticWorkerResponse = {
        type: 'analyze-result',
        requestId: msg.requestId,
        result,
      };
      ctx.postMessage(response);
      return;
    }

    if (msg.type === 'set-background') {
      cachedBgField = rgbaToOklabField(msg.rgba, msg.width, msg.height);
      const response: DiagnosticWorkerResponse = {
        type: 'background-ready',
        requestId: msg.requestId,
        width: msg.width,
        height: msg.height,
      };
      ctx.postMessage(response);
      return;
    }

    if (msg.type === 'live-silhouette') {
      if (!cachedBgField) {
        ctx.postMessage({
          type: 'error',
          requestId: msg.requestId,
          message: 'Background OklabField has not been initialized in worker.',
        } satisfies DiagnosticWorkerResponse);
        return;
      }
      const result = evaluateLiveSilhouette(
        cachedBgField,
        msg.fgRgba,
        msg.fgWidth,
        msg.fgHeight,
        msg.placement,
        msg.stylePack,
      );
      const response: DiagnosticWorkerResponse = {
        type: 'live-silhouette-result',
        requestId: msg.requestId,
        result,
      };
      ctx.postMessage(response);
    }
  } catch (err) {
    const response: DiagnosticWorkerResponse = {
      type: 'error',
      requestId: msg.requestId,
      message: err instanceof Error ? err.message : String(err),
    };
    ctx.postMessage(response);
  }
};
