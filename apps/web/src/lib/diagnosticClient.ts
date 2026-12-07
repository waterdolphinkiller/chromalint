/**
 * @module lib/diagnosticClient
 * Promise-based client for `diagnostic.worker.ts` with latest-wins request
 * cancellation/debouncing and automatic same-thread async fallback in SSR/Vitest.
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
import type {
  DiagnosticWorkerRequest,
  DiagnosticWorkerResponse,
} from '../workers/diagnostic.worker';

export class DiagnosticCancelledError extends Error {
  constructor() {
    super('Diagnostic request superseded by a newer request');
    this.name = 'DiagnosticCancelledError';
  }
}

interface PendingRequest<T> {
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
  kind: 'analyze' | 'background' | 'silhouette';
}

export class DiagnosticClient {
  private worker: Worker | null = null;
  private fallbackBgField: OklabField | null = null;
  private nextRequestId = 1;
  private latestAnalyzeId = 0;
  private latestSilhouetteId = 0;
  private pending = new Map<number, PendingRequest<unknown>>();

  constructor(useWorker = true) {
    if (useWorker && typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(
          new URL('../workers/diagnostic.worker.ts', import.meta.url),
          { type: 'module' },
        );
        this.worker.onmessage = (e: MessageEvent<DiagnosticWorkerResponse>) => {
          this.handleMessage(e.data);
        };
        this.worker.onerror = (err) => {
          for (const req of this.pending.values()) {
            req.reject(new Error(err.message || 'Diagnostic worker error'));
          }
          this.pending.clear();
        };
      } catch {
        this.worker = null;
      }
    }
  }

  public get isUsingWorker(): boolean {
    return this.worker !== null;
  }

  private handleMessage(msg: DiagnosticWorkerResponse): void {
    const req = this.pending.get(msg.requestId);
    if (!req) return;
    this.pending.delete(msg.requestId);

    if (msg.type === 'error') {
      req.reject(new Error(msg.message));
      return;
    }

    if (msg.type === 'analyze-result') {
      if (msg.requestId !== this.latestAnalyzeId) {
        req.reject(new DiagnosticCancelledError());
        return;
      }
      req.resolve(msg.result);
      return;
    }

    if (msg.type === 'live-silhouette-result') {
      if (msg.requestId !== this.latestSilhouetteId) {
        req.reject(new DiagnosticCancelledError());
        return;
      }
      req.resolve(msg.result);
      return;
    }

    if (msg.type === 'background-ready') {
      req.resolve(undefined);
    }
  }

  private cancelPreviousByKind(kind: 'analyze' | 'silhouette'): void {
    for (const [id, req] of this.pending.entries()) {
      if (req.kind === kind) {
        this.pending.delete(id);
        req.reject(new DiagnosticCancelledError());
      }
    }
  }

  /**
   * Run full Character or Game Art diagnostics off the main thread.
   * Supersedes any earlier in-flight `analyze` request (latest-wins).
   */
  public async analyze(input: DiagnosticInput): Promise<DiagnosticRunResult> {
    this.cancelPreviousByKind('analyze');
    const requestId = this.nextRequestId++;
    this.latestAnalyzeId = requestId;

    if (!this.worker) {
      await Promise.resolve();
      if (requestId !== this.latestAnalyzeId) {
        throw new DiagnosticCancelledError();
      }
      return runDiagnostics(input);
    }

    return new Promise<DiagnosticRunResult>((resolve, reject) => {
      this.pending.set(requestId, {
        resolve: resolve as (v: unknown) => void,
        reject,
        kind: 'analyze',
      });
      const payload: DiagnosticWorkerRequest = {
        type: 'analyze',
        requestId,
        input,
      };
      this.worker!.postMessage(payload);
    });
  }

  /**
   * Cache a Game Art background `OklabField` inside the worker so subsequent
   * `evaluateLiveSilhouette` calls run in `< 8ms` while dragging sprites.
   */
  public async setBackground(
    rgba: Uint8ClampedArray | Uint8Array,
    width: number,
    height: number,
  ): Promise<void> {
    if (!this.worker) {
      this.fallbackBgField = rgbaToOklabField(rgba, width, height);
      return;
    }

    const requestId = this.nextRequestId++;
    return new Promise<void>((resolve, reject) => {
      this.pending.set(requestId, {
        resolve: resolve as (v: unknown) => void,
        reject,
        kind: 'background',
      });
      const payload: DiagnosticWorkerRequest = {
        type: 'set-background',
        requestId,
        rgba,
        width,
        height,
      };
      this.worker!.postMessage(payload);
    });
  }

  /**
   * Fast-path live drag silhouette check (`< 8ms` target). Latest-wins cancellation.
   */
  public async evaluateLiveSilhouette(
    fgRgba: Uint8ClampedArray | Uint8Array,
    fgWidth: number,
    fgHeight: number,
    placement: SpritePlacement,
    stylePack?: StyleRulePack,
  ): Promise<LiveSilhouetteEvaluation> {
    this.cancelPreviousByKind('silhouette');
    const requestId = this.nextRequestId++;
    this.latestSilhouetteId = requestId;

    if (!this.worker) {
      await Promise.resolve();
      if (requestId !== this.latestSilhouetteId) {
        throw new DiagnosticCancelledError();
      }
      if (!this.fallbackBgField) {
        throw new Error('Background OklabField has not been initialized via setBackground()');
      }
      return evaluateLiveSilhouette(
        this.fallbackBgField,
        fgRgba,
        fgWidth,
        fgHeight,
        placement,
        stylePack,
      );
    }

    return new Promise<LiveSilhouetteEvaluation>((resolve, reject) => {
      this.pending.set(requestId, {
        resolve: resolve as (v: unknown) => void,
        reject,
        kind: 'silhouette',
      });
      const payload: DiagnosticWorkerRequest = {
        type: 'live-silhouette',
        requestId,
        fgRgba,
        fgWidth,
        fgHeight,
        placement,
        stylePack,
      };
      this.worker!.postMessage(payload);
    });
  }

  public dispose(): void {
    for (const req of this.pending.values()) {
      req.reject(new DiagnosticCancelledError());
    }
    this.pending.clear();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.fallbackBgField = null;
  }
}

let sharedClient: DiagnosticClient | null = null;

export function getDiagnosticClient(): DiagnosticClient {
  if (!sharedClient) {
    sharedClient = new DiagnosticClient();
  }
  return sharedClient;
}
