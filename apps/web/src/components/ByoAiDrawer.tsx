import React, { useEffect, useState } from 'react';
import { Bot, ChevronDown, ChevronUp, Lock, ShieldCheck, Sparkles, X } from 'lucide-react';
import {
  loadByoAiKey,
  requestAiCritique,
  saveByoAiKey,
  type ByoAiProvider,
} from '@/lib/byo-ai';
import { useI18n } from '@/i18n';
import { useStudioStore } from '@/store/studioStore';

export interface ByoAiDrawerProps {
  open: boolean;
  onClose: () => void;
}

export const ByoAiDrawer: React.FC<ByoAiDrawerProps> = ({ open, onClose }) => {
  const { t, locale } = useI18n();
  const [inspectJson, setInspectJson] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const byoAiConfig = useStudioStore((s) => s.byoAiConfig);
  const setByoAiConfig = useStudioStore((s) => s.setByoAiConfig);
  const aiCritique = useStudioStore((s) => s.aiCritique);
  const setAiCritique = useStudioStore((s) => s.setAiCritique);
  const aiCritiqueLoading = useStudioStore((s) => s.aiCritiqueLoading);
  const setAiCritiqueLoading = useStudioStore((s) => s.setAiCritiqueLoading);
  const diagnosticResult = useStudioStore((s) => s.diagnosticResult);

  // Sync saved session/localStorage key when provider changes
  useEffect(() => {
    const existing = loadByoAiKey(byoAiConfig.provider);
    if (existing && !byoAiConfig.apiKey) {
      setByoAiConfig({ apiKey: existing });
    }
  }, [byoAiConfig.provider]);

  if (!open) return null;

  const report = diagnosticResult?.report ?? null;

  const handleProviderChange = (provider: ByoAiProvider) => {
    const storedKey = loadByoAiKey(provider);
    setByoAiConfig({ provider, apiKey: storedKey });
    setErrorMsg(null);
  };

  const handleKeyChange = (apiKey: string) => {
    setByoAiConfig({ apiKey });
    saveByoAiKey(byoAiConfig.provider, apiKey, byoAiConfig.rememberKey);
  };

  const handleRememberToggle = (rememberKey: boolean) => {
    setByoAiConfig({ rememberKey });
    saveByoAiKey(byoAiConfig.provider, byoAiConfig.apiKey || '', rememberKey);
  };

  const handleRunCritique = async () => {
    if (!report) return;
    setAiCritiqueLoading(true);
    setErrorMsg(null);
    try {
      const res = await requestAiCritique(report, { ...byoAiConfig, locale });
      setAiCritique(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI Critique failed');
    } finally {
      setAiCritiqueLoading(false);
    }
  };

  const needsApiKey =
    byoAiConfig.provider === 'openai' ||
    byoAiConfig.provider === 'gemini' ||
    byoAiConfig.provider === 'claude';

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={t.byoAi.title}
      onClick={onClose}
    >
      <aside
        className="studio-panel flex h-full w-full max-w-[380px] flex-col border-l shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#444444] px-4 py-3">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-[#9A9A9A]" />
            <h2 className="text-sm font-semibold text-[#ECECEC]">{t.byoAi.title}</h2>
          </div>
          <button
            type="button"
            className="studio-btn rounded p-1"
            onClick={onClose}
            aria-label={t.byoAi.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="studio-scroll flex-1 space-y-3 overflow-y-auto p-4">
          {/* Locked Sanitized JSON-Only Privacy Badge */}
          <div className="space-y-1.5 rounded border border-[#4CAF7D]/45 bg-[#4CAF7D]/10 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[#4CAF7D]">
                <ShieldCheck className="h-3.5 w-3.5" />
                {t.byoAi.privacyBadge}
              </span>
              <Lock className="h-3 w-3 text-[#4CAF7D]" />
            </div>
            <p className="text-[10px] leading-relaxed text-[#D8D8D8]">{t.byoAi.privacyDesc}</p>
            {report && (
              <button
                type="button"
                className="flex items-center gap-1 text-[10px] font-medium text-[#4CAF7D] hover:underline"
                onClick={() => setInspectJson((v) => !v)}
              >
                {inspectJson ? (
                  <>
                    <ChevronUp className="h-3 w-3" />
                    {t.byoAi.hidePayload}
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3 w-3" />
                    {t.byoAi.inspectPayload}
                  </>
                )}
              </button>
            )}
            {inspectJson && report && (
              <pre className="studio-scroll max-h-48 overflow-auto rounded border border-[#444444] bg-[#242424] p-2 font-mono text-[9px] text-[#D8D8D8]">
                {JSON.stringify(report, null, 2)}
              </pre>
            )}
          </div>

          {/* Provider Configuration */}
          <div className="space-y-2 rounded border border-[#444444] bg-[#303030] p-3">
            <label className="block space-y-1 text-[11px]">
              <span className="text-[#9A9A9A]">{t.byoAi.provider}</span>
              <select
                className="studio-slot w-full rounded px-2 py-1.5 text-xs"
                value={byoAiConfig.provider}
                onChange={(e) => handleProviderChange(e.target.value as ByoAiProvider)}
              >
                <option value="offline">{t.byoAi.providerOffline}</option>
                <option value="openai">{t.byoAi.providerOpenai}</option>
                <option value="gemini">{t.byoAi.providerGemini}</option>
                <option value="claude">{t.byoAi.providerClaude}</option>
                <option value="ollama">{t.byoAi.providerOllama}</option>
              </select>
            </label>

            {byoAiConfig.provider !== 'offline' && (
              <>
                <label className="block space-y-1 text-[11px]">
                  <span className="text-[#9A9A9A]">{t.byoAi.model}</span>
                  <input
                    type="text"
                    className="studio-slot w-full rounded px-2 py-1 text-xs"
                    placeholder={
                      byoAiConfig.provider === 'openai'
                        ? 'gpt-4o-mini'
                        : byoAiConfig.provider === 'gemini'
                          ? 'gemini-2.0-flash'
                          : byoAiConfig.provider === 'claude'
                            ? 'claude-3-5-sonnet-latest'
                            : 'llama3.2'
                    }
                    value={byoAiConfig.model || ''}
                    onChange={(e) => setByoAiConfig({ model: e.target.value })}
                  />
                </label>

                <label className="block space-y-1 text-[11px]">
                  <span className="text-[#9A9A9A]">{t.byoAi.baseUrl}</span>
                  <input
                    type="url"
                    className="studio-slot w-full rounded px-2 py-1 text-xs"
                    placeholder={
                      byoAiConfig.provider === 'ollama'
                        ? 'http://localhost:11434'
                        : 'https://...'
                    }
                    value={byoAiConfig.baseUrl || ''}
                    onChange={(e) => setByoAiConfig({ baseUrl: e.target.value })}
                  />
                </label>
              </>
            )}

            {needsApiKey && (
              <>
                <label className="block space-y-1 text-[11px]">
                  <span className="text-[#9A9A9A]">{t.byoAi.apiKey}</span>
                  <input
                    type="password"
                    className="studio-slot w-full rounded px-2 py-1 font-mono text-xs"
                    placeholder="sk-..."
                    value={byoAiConfig.apiKey || ''}
                    onChange={(e) => handleKeyChange(e.target.value)}
                  />
                </label>

                <label className="flex cursor-pointer items-start gap-2 pt-0.5 text-[10px] text-[#D8D8D8]">
                  <input
                    type="checkbox"
                    checked={byoAiConfig.rememberKey}
                    onChange={(e) => handleRememberToggle(e.target.checked)}
                  />
                  <div>
                    <div>{t.byoAi.rememberKey}</div>
                    <div className="text-[#9A9A9A]">{t.byoAi.rememberKeyHint}</div>
                  </div>
                </label>
              </>
            )}

            <button
              type="button"
              className="studio-btn flex w-full items-center justify-center gap-1.5 rounded border-[#5A5A5A] bg-[#3B3B3B] py-2 text-xs font-medium text-[#ECECEC]"
              disabled={!report || aiCritiqueLoading}
              onClick={handleRunCritique}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {aiCritiqueLoading ? t.byoAi.running : t.byoAi.runCritique}
            </button>
          </div>

          {errorMsg && (
            <div className="rounded border border-[#D9534F] bg-[#D9534F]/15 p-2.5 text-xs text-[#D9534F]">
              {errorMsg}
            </div>
          )}

          {!report && <p className="text-center text-xs text-[#9A9A9A]">{t.byoAi.noReportYet}</p>}

          {/* Structured Critique Output */}
          {aiCritique && (
            <div className="space-y-3 rounded border border-[#444444] bg-[#303030] p-3">
              <div className="flex items-center justify-between text-[10px] text-[#9A9A9A]">
                <span className="font-semibold uppercase tracking-wider">
                  {t.byoAi.summaryTitle}
                </span>
                <span className="font-mono uppercase">{aiCritique.provider}</span>
              </div>
              <p className="text-xs leading-relaxed text-[#ECECEC]">{aiCritique.summary}</p>

              <div className="border-t border-[#444444] pt-2">
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#9A9A9A]">
                  {t.byoAi.actionsTitle}
                </div>
                <ul className="space-y-1.5 text-[11px] leading-relaxed text-[#D8D8D8]">
                  {aiCritique.bulletActions.map((act, idx) => (
                    <li
                      key={idx}
                      className="rounded border border-[#444444] bg-[#2B2B2B] px-2.5 py-1.5"
                    >
                      {act}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
