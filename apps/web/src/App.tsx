import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { MOOD_KEY_LIST, type MoodKeyId } from '@chromalint/rule-engine';
import type { BlindEntryInput } from '@/lib/blind-tournament';
import { moodKeyToRenderGrading } from '@/lib/registry';
import { renderSnapshotThumbnail } from '@/labs/canvasBridge';
import { useStudioEngine } from '@/labs/useStudioEngine';
import { useI18n } from '@/i18n';
import { createDefaultGradingSnapshot, useStudioStore } from '@/store/studioStore';
import { BottomFilmstrip } from '@/components/BottomFilmstrip';
import { RightInspector } from '@/components/RightInspector';
import { StreamerOverlay, type StreamerRipple } from '@/components/StreamerOverlay';
import { StudioCanvas } from '@/components/StudioCanvas';
import { TopBar } from '@/components/TopBar';

// Lazy-load secondary modals & drawers to keep core interactive studio bundle ultra-lean
const ExportHubModal = lazy(() =>
  import('@/components/ExportHubModal').then((m) => ({ default: m.ExportHubModal })),
);
const PackStudioModal = lazy(() =>
  import('@/components/PackStudioModal').then((m) => ({ default: m.PackStudioModal })),
);
const ByoAiDrawer = lazy(() =>
  import('@/components/ByoAiDrawer').then((m) => ({ default: m.ByoAiDrawer })),
);
const MatrixCompareModal = lazy(() =>
  import('@/components/MatrixCompareModal').then((m) => ({ default: m.MatrixCompareModal })),
);
const BlindTournamentModal = lazy(() =>
  import('@/components/BlindTournamentModal').then((m) => ({ default: m.BlindTournamentModal })),
);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export const App: React.FC = () => {
  useStudioEngine();
  const { t, locale } = useI18n();

  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<'checkup' | 'tune' | 'subview'>('checkup');
  const [zenMode, setZenMode] = useState(false);

  const [exportHubOpen, setExportHubOpen] = useState(false);
  const [packStudioOpen, setPackStudioOpen] = useState(false);
  const [byoAiOpen, setByoAiOpen] = useState(false);
  const [tournamentOpen, setTournamentOpen] = useState(false);
  const [tournamentEntries, setTournamentEntries] = useState<BlindEntryInput[]>([]);

  const [spaceHeld, setSpaceHeld] = useState(false);
  const [spriteDragToolActive, setSpriteDragToolActive] = useState(false);
  const [ripples, setRipples] = useState<StreamerRipple[]>([]);
  const [pressedKeys, setPressedKeys] = useState<string[]>([]);
  const rippleIdRef = useRef(1);
  const keyClearTimerRef = useRef<number | null>(null);

  const matrixCompareOpen = useStudioStore((s) => s.matrixCompareOpen);
  const setMatrixCompareOpen = useStudioStore((s) => s.setMatrixCompareOpen);
  const streamerMode = useStudioStore((s) => s.streamerMode);

  const pushKeycap = useCallback((label: string) => {
    setPressedKeys((prev) => [...prev.slice(-2), label]);
    if (keyClearTimerRef.current !== null) {
      window.clearTimeout(keyClearTimerRef.current);
    }
    keyClearTimerRef.current = window.setTimeout(() => {
      setPressedKeys([]);
    }, 1100);
  }, []);

  const handleCanvasClickRipple = useCallback(
    (clientX: number, clientY: number) => {
      if (!streamerMode) return;
      const id = rippleIdRef.current++;
      setRipples((prev) => [...prev.slice(-4), { id, x: clientX, y: clientY }]);
      window.setTimeout(() => {
        setRipples((prev) => prev.filter((r) => r.id !== id));
      }, 700);
    },
    [streamerMode],
  );

  // Build entries & launch Blind A/B Tournament (supports Character A-H Variants OR Game Art 6 Mood Keys!)
  const launchBlindTournament = useCallback(() => {
    const s = useStudioStore.getState();
    let entries: BlindEntryInput[] = [];

    if (s.activeLab === 'character') {
      entries = s.variants.map((v) => ({
        id: v.id,
        realLabel: `${v.slot} — ${v.label}`,
        realDetails: `ΔL ${v.grading.global.deltaL.toFixed(2)}, ΔC ${v.grading.global.deltaC.toFixed(2)}, Δh ${Math.round(v.grading.global.deltaH)}°`,
        thumbnailDataUrl: v.thumbnailDataUrl || renderSnapshotThumbnail(v.grading, 260),
      }));
    } else {
      const base = createDefaultGradingSnapshot();
      entries = MOOD_KEY_LIST.map((preset) => {
        const mapped = moodKeyToRenderGrading(preset);
        const snap = {
          ...base,
          global: {
            ...base.global,
            deltaL: mapped.globalDelta.deltaL,
            deltaC: mapped.globalDelta.deltaC,
            contrast: mapped.globalDelta.contrast,
          },
          threeWay: mapped.threeWay,
        };
        const locName =
          locale === 'zh'
            ? preset.i18n['zh-CN'].name
            : locale === 'ja'
              ? preset.i18n.ja.name
              : preset.i18n.en.name;
        return {
          id: preset.id,
          realLabel: locName,
          realDetails: preset.id,
          thumbnailDataUrl: renderSnapshotThumbnail(snap, 240),
        };
      });
    }

    setTournamentEntries(entries);
    if (entries.length >= 2) {
      s.startBlindTournament(entries);
    }
    setTournamentOpen(true);
  }, [locale]);

  const handleApplyTournamentWinner = useCallback((realId: string) => {
    const s = useStudioStore.getState();
    if (s.activeLab === 'character') {
      s.selectVariant(realId);
      s.showRationale('Applied Blind A/B Tournament winner variant');
    } else {
      s.applyMoodKey(realId as MoodKeyId, 1);
      s.showRationale(`Applied Blind A/B Tournament winner Mood Key: ${realId}`);
    }
  }, []);

  // Global Studio Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;

      const s = useStudioStore.getState();
      const key = e.key;
      const lower = key.toLowerCase();

      if (s.streamerMode && !e.repeat) {
        const displayKey = key === ' ' ? 'SPACE' : key.length === 1 ? key.toUpperCase() : key;
        pushKeycap(displayKey);
      }

      // Undo / Redo
      if ((e.ctrlKey || e.metaKey) && lower === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }

      if (key === ' ') {
        e.preventDefault();
        setSpaceHeld(true);
        return;
      }

      if (key === '\\') {
        e.preventDefault();
        if (!s.flashOriginal) s.setFlashOriginal(true);
        return;
      }

      if (key === 'Tab') {
        e.preventDefault();
        setZenMode((z) => !z);
        return;
      }

      if (key === 'Escape') {
        setExportHubOpen(false);
        setPackStudioOpen(false);
        setByoAiOpen(false);
        setTournamentOpen(false);
        s.setMatrixCompareOpen(false);
        setZenMode(false);
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (lower === 'v') {
        setSpriteDragToolActive((v) => !v);
        s.setActiveMaskTool('none');
      } else if (lower === 'c') {
        s.setSplitMode(s.splitMode === 'off' ? 'vertical' : 'off');
      } else if (lower === 's') {
        s.toggleSquint();
      } else if (lower === 'g') {
        s.setOverlayMode(s.overlayMode === 'value-3' ? 'normal' : 'value-3');
      } else if (lower === 'h') {
        s.setOverlayMode(
          s.overlayMode === 'saliency-heatmap' ? 'normal' : 'saliency-heatmap',
        );
      } else if (lower === 'm') {
        s.setMatrixCompareOpen(!s.matrixCompareOpen);
      } else if (/^[1-8]$/.test(key)) {
        const idx = Number(key) - 1;
        const targetVariant = s.variants[idx];
        if (targetVariant) {
          s.selectVariant(targetVariant.id);
          s.showRationale(`Switched to Variant ${targetVariant.slot} (${targetVariant.label})`);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        setSpaceHeld(false);
      } else if (e.key === '\\') {
        useStudioStore.getState().setFlashOriginal(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [pushKeycap]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#3A3A3A] text-[#D8D8D8]">
      {/* 36px Compact Studio Top Bar (hidden in Zen Mode) */}
      {!zenMode && (
        <TopBar
          onOpenExportHub={() => setExportHubOpen(true)}
          onOpenPackStudio={() => setPackStudioOpen(true)}
          onOpenByoAi={() => setByoAiOpen(true)}
        />
      )}

      {/* Zen Mode Exit Pill */}
      {zenMode && (
        <button
          type="button"
          className="studio-panel fixed left-3 top-3 z-40 rounded-full border px-3 py-1 text-[11px] font-medium shadow-lg hover:bg-[#3B3B3B]"
          onClick={() => setZenMode(false)}
        >
          {t.app.zenModeExit}
        </button>
      )}

      {/* Main Workspace: 75%+ Unbounded Canvas + Collapsible 300px Right Inspector */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        <StudioCanvas
          spaceHeld={spaceHeld}
          spriteDragToolActive={spriteDragToolActive}
          onCanvasClickRipple={handleCanvasClickRipple}
          onPinFocused={() => {
            setInspectorCollapsed(false);
            setInspectorTab('checkup');
          }}
        />

        {!zenMode && (
          <RightInspector
            collapsed={inspectorCollapsed}
            onToggleCollapse={() => setInspectorCollapsed((c) => !c)}
            activeTab={inspectorTab}
            onTabChange={setInspectorTab}
            onOpenExportHub={() => setExportHubOpen(true)}
          />
        )}
      </main>

      {/* Bottom Variant Filmstrip / 6 Mood Keys + 22px Keyboard Shortcut Bar */}
      {!zenMode && (
        <BottomFilmstrip
          onOpenMatrixCompare={() => setMatrixCompareOpen(true)}
          onStartBlindTournament={launchBlindTournament}
        />
      )}

      {/* Streamer Mode Live Critique HUD */}
      <StreamerOverlay ripples={ripples} pressedKeys={pressedKeys} />

      {/* Lazy-Loaded Modals & Drawers */}
      <Suspense fallback={null}>
        {exportHubOpen && (
          <ExportHubModal open={exportHubOpen} onClose={() => setExportHubOpen(false)} />
        )}
        {packStudioOpen && (
          <PackStudioModal open={packStudioOpen} onClose={() => setPackStudioOpen(false)} />
        )}
        {byoAiOpen && <ByoAiDrawer open={byoAiOpen} onClose={() => setByoAiOpen(false)} />}
        {matrixCompareOpen && (
          <MatrixCompareModal
            open={matrixCompareOpen}
            onClose={() => setMatrixCompareOpen(false)}
          />
        )}
        {tournamentOpen && (
          <BlindTournamentModal
            open={tournamentOpen}
            entries={tournamentEntries}
            onRestart={launchBlindTournament}
            onApplyWinner={handleApplyTournamentWinner}
            onClose={() => {
              setTournamentOpen(false);
              useStudioStore.getState().closeBlindTournament();
            }}
          />
        )}
      </Suspense>
    </div>
  );
};

export default App;
