/**
 * @packageDocumentation
 * `@chromalint/rule-engine` — Zero-DOM Character Color Engine, Game Art Readability Engine,
 * 6 deterministic 3-Way OKLab Mood Keys, and 4 built-in procedural 10-second triage demo cases.
 */

import { CharacterDiagnosticEngine } from './character-engine.js';
import { GameArtDiagnosticEngine } from './game-engine.js';
import type { DiagnosticInput, DiagnosticRunResult, IDiagnosticEngine } from './types.js';

export type {
  DemoCaseAssets,
  DemoCaseId,
  DiagnosticImageBuffer,
  DiagnosticInput,
  DiagnosticOverlays,
  DiagnosticRunResult,
  FixPrescription,
  IDiagnosticEngine,
  LiveSilhouetteEvaluation,
  MoodKeyId,
  MoodKeyPreset,
  OklabTintVector,
} from './types.js';

export {
  DEFAULT_CHARACTER_THRESHOLDS,
  DEFAULT_GAME_THRESHOLDS,
  RULE_ENGINE_VERSION,
} from './shared.js';

export { CharacterDiagnosticEngine } from './character-engine.js';
export { GameArtDiagnosticEngine, evaluateLiveSilhouette } from './game-engine.js';

export {
  MOOD_KEY_LIST,
  MOOD_KEY_PRESETS,
  applyMoodKeyRgb,
  createMoodKeyTransform,
  getMoodKeyPreset,
} from './mood-keys.js';

export {
  DEMO_CASE_IDS,
  generateDemoCase,
  isDemoCaseId,
} from './demo-cases.js';

const characterEngine: IDiagnosticEngine = new CharacterDiagnosticEngine();
const gameEngine: IDiagnosticEngine = new GameArtDiagnosticEngine();

/**
 * Unified diagnostic dispatcher.
 * Routes to `CharacterDiagnosticEngine` (`mode: 'character'`) or `GameArtDiagnosticEngine`
 * (`mode: 'game'`, or automatically when `input.background` is provided).
 */
export function runDiagnostics(input: DiagnosticInput): DiagnosticRunResult {
  const mode = input.mode ?? (input.background ? 'game' : 'character');
  if (mode === 'game') {
    return gameEngine.analyze({ ...input, mode: 'game' });
  }
  return characterEngine.analyze({ ...input, mode: 'character' });
}
