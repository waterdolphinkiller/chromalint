import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validatePack, type PackKind } from "../src/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REGISTRY_ROOT = resolve(__dirname, "../../../registry");

const CATEGORY_DIRS: Array<{ dir: string; kind: Extract<PackKind, "style" | "case" | "faction"> }> = [
  { dir: "style-packs", kind: "style" },
  { dir: "case-packs", kind: "case" },
  { dir: "faction-packs", kind: "faction" },
];

function readJson(filePath: string): unknown {
  return JSON.parse(readFileSync(filePath, "utf-8"));
}

describe("ChromaLint registry pack validation", () => {
  it("validates registry/index.json and confirms at least 15 packs", () => {
    const indexJson = readJson(join(REGISTRY_ROOT, "index.json"));
    const result = validatePack("registry-index", indexJson);
    expect(result.ok, result.ok ? "" : JSON.stringify(result.errors, null, 2)).toBe(true);
    if (result.ok) {
      expect(result.data.packs.length).toBeGreaterThanOrEqual(15);
    }
  });

  it("validates EVERY pack JSON file on disk against its strict Zod schema", () => {
    const discoveredPaths = new Set<string>();
    const stylePackIds = new Set<string>();
    const caseStyleRefs: Array<{ caseId: string; stylePackId: string }> = [];

    for (const { dir, kind } of CATEGORY_DIRS) {
      const folder = join(REGISTRY_ROOT, dir);
      const files = readdirSync(folder)
        .filter((f) => f.endsWith(".json"))
        .sort();

      expect(files.length).toBeGreaterThan(0);

      for (const file of files) {
        const relPath = `${dir}/${file}`;
        discoveredPaths.add(relPath);

        const rawText = readFileSync(join(folder, file), "utf-8");
        expect(rawText).not.toMatch(/[A-Za-z]:\\/);

        const parsed = JSON.parse(rawText);
        const result = validatePack(kind, parsed);
        expect(
          result.ok,
          `Pack ${relPath} failed validation: ${result.ok ? "" : JSON.stringify(result.errors, null, 2)}`
        ).toBe(true);

        if (result.ok) {
          expect(`${result.data.id}.pack.json`).toBe(file);
          expect(result.data.license).toBe("CC-BY-4.0");

          if (result.kind === "style") {
            stylePackIds.add(result.data.id);
          } else if (result.kind === "case" && result.data.stylePackId) {
            caseStyleRefs.push({
              caseId: result.data.id,
              stylePackId: result.data.stylePackId,
            });
          }
        }
      }
    }

    expect(discoveredPaths.size).toBeGreaterThanOrEqual(15);

    for (const ref of caseStyleRefs) {
      expect(
        stylePackIds.has(ref.stylePackId),
        `Case pack ${ref.caseId} references unknown stylePackId "${ref.stylePackId}"`
      ).toBe(true);
    }

    const indexResult = validatePack("registry-index", readJson(join(REGISTRY_ROOT, "index.json")));
    expect(indexResult.ok).toBe(true);
    if (indexResult.ok) {
      const indexedPaths = new Set(indexResult.data.packs.map((entry) => entry.path));
      expect(indexedPaths).toEqual(discoveredPaths);

      for (const entry of indexResult.data.packs) {
        const packData = readJson(join(REGISTRY_ROOT, entry.path)) as {
          id: string;
          name: string;
          version: string;
          license: string;
          author: { handle: string };
        };
        expect(entry.id).toBe(packData.id);
        expect(entry.name).toBe(packData.name);
        expect(entry.version).toBe(packData.version);
        expect(entry.license).toBe(packData.license);
        expect(entry.authorHandle).toBe(packData.author.handle);
      }
    }
  });
});
