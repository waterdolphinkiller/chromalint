import React from 'react';
import { Download, RotateCcw, Trophy, X } from 'lucide-react';
import {
  exportBlindVoteHtml,
  resolveBlindContestant,
  type BlindEntryInput,
} from '@/lib/blind-tournament';
import { downloadText } from '@/lib/export-helpers';
import { useI18n } from '@/i18n';
import { useStudioStore } from '@/store/studioStore';

export interface BlindTournamentModalProps {
  open: boolean;
  entries: BlindEntryInput[];
  onRestart: () => void;
  onApplyWinner: (realId: string) => void;
  onClose: () => void;
}

export const BlindTournamentModal: React.FC<BlindTournamentModalProps> = ({
  open,
  entries,
  onRestart,
  onApplyWinner,
  onClose,
}) => {
  const { t } = useI18n();
  const tournament = useStudioStore((s) => s.tournament);
  const voteBlindTournament = useStudioStore((s) => s.voteBlindTournament);
  const canvasMatte = useStudioStore((s) => s.canvasMatte);
  const projectName = useStudioStore((s) => s.projectName);
  const showRationale = useStudioStore((s) => s.showRationale);

  if (!open) return null;

  const activeMatch = tournament?.matches.find((m) => m.matchId === tournament.activeMatchId);
  const left = activeMatch && tournament
    ? resolveBlindContestant(tournament, activeMatch.leftBlindId)
    : undefined;
  const right = activeMatch && tournament
    ? resolveBlindContestant(tournament, activeMatch.rightBlindId)
    : undefined;

  const handleExportHtml = () => {
    if (entries.length < 2) return;
    const html = exportBlindVoteHtml(entries, {
      title: `${projectName} — Blind A/B Color Vote`,
      subtitle: t.tournament.subtitle,
    });
    downloadText(html, 'chromalint-blind-vote.html', 'text/html;charset=utf-8');
    showRationale('Exported self-contained offline Blind A/B voting HTML file');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t.tournament.title}
      onClick={onClose}
    >
      <div
        className="studio-panel flex max-h-[90vh] w-full max-w-4xl flex-col rounded border shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#444444] px-4 py-2.5">
          <div>
            <h2 className="text-sm font-semibold text-[#ECECEC]">{t.tournament.title}</h2>
            <p className="text-[11px] text-[#9A9A9A]">{t.tournament.subtitle}</p>
          </div>
          <div className="flex items-center gap-1.5">
            {entries.length >= 2 && (
              <button
                type="button"
                className="studio-btn flex items-center gap-1 rounded px-2.5 py-1 text-[11px]"
                onClick={handleExportHtml}
              >
                <Download className="h-3.5 w-3.5 text-[#9A9A9A]" />
                {t.tournament.exportOfflineHtml}
              </button>
            )}
            <button
              type="button"
              className="studio-btn rounded p-1"
              onClick={onClose}
              aria-label={t.tournament.close}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="studio-scroll flex-1 overflow-y-auto p-4">
          {!tournament || entries.length < 2 ? (
            <div className="rounded border border-dashed border-[#444444] p-8 text-center text-xs text-[#9A9A9A]">
              {t.tournament.needTwo}
            </div>
          ) : !tournament.completed && activeMatch && left && right ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="rounded border border-[#444444] bg-[#333333] px-2 py-0.5 font-mono text-[11px] text-[#D8D8D8]">
                  {t.tournament.roundLabel} {tournament.currentRound} · {t.tournament.matchLabel}{' '}
                  {activeMatch.indexInRound + 1}
                </span>
                <span className="text-[11px] text-[#9A9A9A]">{t.tournament.blindNotice}</span>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {[left, right].map((contestant) => (
                  <button
                    key={contestant.blindId}
                    type="button"
                    className="group flex flex-col overflow-hidden rounded border border-[#444444] bg-[#303030] text-left transition-colors hover:border-[#D8D8D8]"
                    onClick={() => voteBlindTournament(activeMatch.matchId, contestant.blindId)}
                  >
                    <div
                      className="flex aspect-[4/3] w-full items-center justify-center p-3"
                      style={{ backgroundColor: canvasMatte }}
                    >
                      {contestant.thumbnailDataUrl ? (
                        <img
                          src={contestant.thumbnailDataUrl}
                          alt={contestant.blindAlias}
                          className="max-h-full max-w-full object-contain"
                        />
                      ) : (
                        <span className="font-mono text-lg text-[#9A9A9A]">
                          {contestant.blindAlias}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between border-t border-[#444444] px-3 py-2.5">
                      <span className="text-xs font-semibold text-[#ECECEC]">
                        {contestant.blindAlias}
                      </span>
                      <span className="rounded bg-[#3B3B3B] px-2 py-1 text-[11px] font-medium text-[#D8D8D8] group-hover:bg-[#4CAF7D] group-hover:text-[#1A1A1A]">
                        {t.tournament.voteThis}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#ECECEC]">
                  <Trophy className="h-4 w-4 text-[#D99B26]" />
                  <span>{t.tournament.resultsTitle}</span>
                </div>
                <button
                  type="button"
                  className="studio-btn flex items-center gap-1 rounded px-2 py-1 text-[11px]"
                  onClick={onRestart}
                >
                  <RotateCcw className="h-3 w-3" />
                  {t.tournament.restart}
                </button>
              </div>

              <div className="space-y-2">
                {tournament.rankings.map((blindId, rankIdx) => {
                  const c = resolveBlindContestant(tournament, blindId);
                  if (!c) return null;
                  const isChampion = rankIdx === 0;
                  return (
                    <div
                      key={blindId}
                      className={`flex items-center justify-between gap-3 rounded border p-2 ${
                        isChampion
                          ? 'border-[#4CAF7D] bg-[#363D38]'
                          : 'border-[#444444] bg-[#303030]'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-7 text-center font-mono text-sm font-bold text-[#D8D8D8]">
                          #{rankIdx + 1}
                        </span>
                        {c.thumbnailDataUrl && (
                          <img
                            src={c.thumbnailDataUrl}
                            alt={c.realLabel}
                            className="h-12 w-16 rounded-sm bg-[#3A3A3A] object-contain"
                          />
                        )}
                        <div>
                          <div className="text-xs font-semibold text-[#ECECEC]">{c.realLabel}</div>
                          <div className="font-mono text-[10px] text-[#9A9A9A]">
                            {c.blindAlias}
                            {c.realDetails ? ` · ${c.realDetails}` : ''}
                          </div>
                        </div>
                      </div>
                      {isChampion && (
                        <button
                          type="button"
                          className="studio-btn rounded border-[#4CAF7D] px-2.5 py-1 text-[11px] font-medium text-[#ECECEC]"
                          onClick={() => {
                            onApplyWinner(c.realId);
                            onClose();
                          }}
                        >
                          {t.tournament.applyWinner}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
