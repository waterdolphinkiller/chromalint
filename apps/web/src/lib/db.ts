/**
 * @module lib/db
 * Local-first IndexedDB persistence layer powered by `idb` for saved projects,
 * Character Lab A–H variants, custom user packs, and validated project snapshots.
 * Falls back cleanly to an in-memory store when IndexedDB is unavailable (SSR/tests).
 */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  AnalysisMode,
  DiagnosticCasePack,
  FactionBiomePack,
  ProjectSnapshot,
  StyleRulePack,
} from '@chromalint/pack-schema';
import type {
  GamutMaskState,
  GradeParams,
  RegionGradeParams,
  SoftSelectionParams,
  SpriteTransform,
  ThreeWayLightingParams,
} from '../gl/ChromaRenderer';

export interface SavedProjectRecord {
  id: string;
  name: string;
  mode: AnalysisMode;
  activeStylePackId: string;
  activeCasePackId?: string;
  activeFactionPackId?: string;
  updatedAt: string;
  createdAt: string;
  thumbnailDataUrl?: string;
  globalGrade: GradeParams;
  threeWay: ThreeWayLightingParams;
  gamutMask: GamutMaskState;
  spriteTransform?: SpriteTransform;
}

export interface SavedVariantRecord {
  id: string;
  projectId: string;
  slot: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';
  label: string;
  createdAt: string;
  global: GradeParams;
  softSelection: SoftSelectionParams;
  regions: Record<number, RegionGradeParams>;
  threeWay: ThreeWayLightingParams;
  gamutMask: GamutMaskState;
  thumbnailDataUrl?: string;
  score?: number;
}

export type CustomPackUnion = StyleRulePack | DiagnosticCasePack | FactionBiomePack;

export interface CustomPackRecord {
  id: string;
  kind: 'style' | 'case' | 'faction';
  updatedAt: string;
  pack: CustomPackUnion;
}

interface ChromaLintDBSchema extends DBSchema {
  projects: {
    key: string;
    value: SavedProjectRecord;
    indexes: { 'by-updated': string };
  };
  variants: {
    key: string;
    value: SavedVariantRecord;
    indexes: { 'by-project': string };
  };
  customPacks: {
    key: string;
    value: CustomPackRecord;
    indexes: { 'by-kind': string };
  };
  snapshots: {
    key: string;
    value: ProjectSnapshot;
    indexes: { 'by-updated': string };
  };
}

const DB_NAME = 'chromalint-studio-db';
const DB_VERSION = 1;

// In-memory fallback for Node/Vitest or environments where IndexedDB is disabled
const memProjects = new Map<string, SavedProjectRecord>();
const memVariants = new Map<string, SavedVariantRecord>();
const memCustomPacks = new Map<string, CustomPackRecord>();
const memSnapshots = new Map<string, ProjectSnapshot>();

let dbPromise: Promise<IDBPDatabase<ChromaLintDBSchema>> | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

async function getDb(): Promise<IDBPDatabase<ChromaLintDBSchema> | null> {
  if (!hasIndexedDb()) return null;
  if (!dbPromise) {
    dbPromise = openDB<ChromaLintDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('projects')) {
          const store = db.createObjectStore('projects', { keyPath: 'id' });
          store.createIndex('by-updated', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('variants')) {
          const store = db.createObjectStore('variants', { keyPath: 'id' });
          store.createIndex('by-project', 'projectId');
        }
        if (!db.objectStoreNames.contains('customPacks')) {
          const store = db.createObjectStore('customPacks', { keyPath: 'id' });
          store.createIndex('by-kind', 'kind');
        }
        if (!db.objectStoreNames.contains('snapshots')) {
          const store = db.createObjectStore('snapshots', { keyPath: 'id' });
          store.createIndex('by-updated', 'updatedAt');
        }
      },
    });
  }
  return dbPromise;
}

// --- Projects ---

export async function saveProject(record: SavedProjectRecord): Promise<void> {
  const db = await getDb();
  if (!db) {
    memProjects.set(record.id, structuredClone(record));
    return;
  }
  await db.put('projects', record);
}

export async function getProject(id: string): Promise<SavedProjectRecord | undefined> {
  const db = await getDb();
  if (!db) return memProjects.get(id);
  return db.get('projects', id);
}

export async function listProjects(): Promise<SavedProjectRecord[]> {
  const db = await getDb();
  const rows = db ? await db.getAll('projects') : [...memProjects.values()];
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function deleteProject(id: string): Promise<void> {
  const db = await getDb();
  if (!db) {
    memProjects.delete(id);
    for (const [k, v] of memVariants.entries()) {
      if (v.projectId === id) memVariants.delete(k);
    }
    return;
  }
  const tx = db.transaction(['projects', 'variants'], 'readwrite');
  await tx.objectStore('projects').delete(id);
  const idx = tx.objectStore('variants').index('by-project');
  for await (const cursor of idx.iterate(id)) {
    await cursor.delete();
  }
  await tx.done;
}

// --- A-H Variants ---

export async function saveVariant(record: SavedVariantRecord): Promise<void> {
  const db = await getDb();
  if (!db) {
    memVariants.set(record.id, structuredClone(record));
    return;
  }
  await db.put('variants', record);
}

export async function listVariantsByProject(projectId: string): Promise<SavedVariantRecord[]> {
  const db = await getDb();
  const rows = db
    ? await db.getAllFromIndex('variants', 'by-project', projectId)
    : [...memVariants.values()].filter((v) => v.projectId === projectId);
  return rows.sort((a, b) => a.slot.localeCompare(b.slot));
}

export async function deleteVariant(id: string): Promise<void> {
  const db = await getDb();
  if (!db) {
    memVariants.delete(id);
    return;
  }
  await db.delete('variants', id);
}

// --- Custom User Packs ---

export async function saveCustomPack(pack: CustomPackUnion): Promise<void> {
  const record: CustomPackRecord = {
    id: pack.id,
    kind: pack.kind,
    updatedAt: new Date().toISOString(),
    pack,
  };
  const db = await getDb();
  if (!db) {
    memCustomPacks.set(record.id, structuredClone(record));
    return;
  }
  await db.put('customPacks', record);
}

export async function listCustomPacks(kind?: 'style' | 'case' | 'faction'): Promise<CustomPackRecord[]> {
  const db = await getDb();
  const rows = db
    ? kind
      ? await db.getAllFromIndex('customPacks', 'by-kind', kind)
      : await db.getAll('customPacks')
    : [...memCustomPacks.values()].filter((r) => (!kind ? true : r.kind === kind));
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function deleteCustomPack(id: string): Promise<void> {
  const db = await getDb();
  if (!db) {
    memCustomPacks.delete(id);
    return;
  }
  await db.delete('customPacks', id);
}

// --- Project Snapshots ---

export async function saveSnapshot(snapshot: ProjectSnapshot): Promise<void> {
  const db = await getDb();
  if (!db) {
    memSnapshots.set(snapshot.id, structuredClone(snapshot));
    return;
  }
  await db.put('snapshots', snapshot);
}

export async function listSnapshots(): Promise<ProjectSnapshot[]> {
  const db = await getDb();
  const rows = db ? await db.getAll('snapshots') : [...memSnapshots.values()];
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function deleteSnapshot(id: string): Promise<void> {
  const db = await getDb();
  if (!db) {
    memSnapshots.delete(id);
    return;
  }
  await db.delete('snapshots', id);
}

/** Utility for tests to clear the fallback in-memory stores. */
export function clearMemoryDb(): void {
  memProjects.clear();
  memVariants.clear();
  memCustomPacks.clear();
  memSnapshots.clear();
}
