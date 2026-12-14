import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, Play, RefreshCw, Save, Trash2 } from 'lucide-react';
import { kbApi, qaApi, settingsApi } from '../api/client';
import { useAppStore } from '../store/AppContext';
import type { AppSettings } from '../types';
import { TopBar } from '../components/TopBar';
import { LoadingSkeleton } from '../components/LoadingSkeleton';

export default function Settings() {
  const { addToast } = useAppStore();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const s = await settingsApi.get();
      setSettings(s);
    } catch {
      // Error surfaced by API interceptor toast
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const updated = await settingsApi.update(settings);
      setSettings(updated);
      addToast('success', 'Settings saved to SQLite database.');
    } catch {
      // Error surfaced by API interceptor toast
    } finally {
      setSaving(false);
    }
  }

  async function handleExportKb() {
    try {
      const snapshot = await kbApi.exportSnapshot();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `knowledgevault_snapshot_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      addToast('success', 'Exported complete Knowledge Base snapshot JSON.');
    } catch {
      // Error surfaced by API interceptor toast
    }
  }

  async function handleRechainAll() {
    setReplaying(true);
    try {
      const res = await kbApi.replayForwardChainAll();
      addToast(
        'success',
        `Re-evaluated rules across ${res.documents_processed} documents (${res.total_inferred} total inferred facts).`,
      );
    } catch {
      // Error surfaced by API interceptor toast
    } finally {
      setReplaying(false);
    }
  }

  async function handleClearHistory() {
    setClearingHistory(true);
    try {
      const res = await qaApi.clearHistory();
      setConfirmClearHistory(false);
      addToast('success', `Cleared ${res.deleted} logged questions from history.`);
    } catch {
      // Error surfaced by API interceptor toast
    } finally {
      setClearingHistory(false);
    }
  }

  return (
    <div className="min-h-screen">
      <TopBar
        title="System Settings"
        subtitle="Configure symbolic reasoning depth, 3D graph density, question suggestion limits, and Knowledge Base maintenance"
        primaryCtaLabel="Explore 3D Graph"
        primaryCtaTo="/graph"
      />

      <main className="mx-auto max-w-4xl space-y-6 p-6">
        {loading || !settings ? (
          <LoadingSkeleton rows={4} variant="table" />
        ) : (
          <>
            <form
              onSubmit={handleSave}
              className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-6 space-y-5"
            >
              <div>
                <h2 className="font-display text-base font-semibold text-[#F0F2FF]">
                  Reasoning &amp; Visualization Preferences
                </h2>
                <p className="mt-0.5 text-xs text-[#AEB4D4]">
                  Persisted in SQLite and applied across ingestion, Q&amp;A backward chaining, and the 3D Knowledge Graph
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="default-graph-mode"
                    className="mb-1.5 block text-xs font-medium text-[#AEB4D4]"
                  >
                    Default Knowledge Graph Display Mode
                  </label>
                  <select
                    id="default-graph-mode"
                    value={settings.default_graph_mode}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        default_graph_mode: e.target.value as AppSettings['default_graph_mode'],
                      })
                    }
                    className="w-full rounded-xl border border-[#303A70] bg-[#141934] px-3 py-2 text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
                  >
                    <option value="3d">3D Knowledge Graph</option>
                    <option value="2d">2D Knowledge Graph</option>
                    <option value="tree">Hierarchical Tree View</option>
                    <option value="explorer">Relationship Explorer</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="suggestions-limit"
                    className="mb-1.5 block text-xs font-medium text-[#AEB4D4]"
                  >
                    Suggested Questions Per Document (5–10)
                  </label>
                  <input
                    id="suggestions-limit"
                    type="number"
                    min={5}
                    max={10}
                    value={settings.suggestions_limit}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        suggestions_limit: Math.min(10, Math.max(5, Number(e.target.value) || 8)),
                      })
                    }
                    className="w-full rounded-xl border border-[#303A70] bg-[#141934] px-3 py-2 font-mono text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="max-backward-depth"
                    className="mb-1.5 block text-xs font-medium text-[#AEB4D4]"
                  >
                    Max Backward Chaining Depth (1–6)
                  </label>
                  <input
                    id="max-backward-depth"
                    type="number"
                    min={1}
                    max={6}
                    value={settings.max_backward_depth}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        max_backward_depth: Math.min(6, Math.max(1, Number(e.target.value) || 4)),
                      })
                    }
                    className="w-full rounded-xl border border-[#303A70] bg-[#141934] px-3 py-2 font-mono text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="max-graph-nodes"
                    className="mb-1.5 block text-xs font-medium text-[#AEB4D4]"
                  >
                    Max 3D Graph Triples Loaded (30–400)
                  </label>
                  <input
                    id="max-graph-nodes"
                    type="number"
                    min={30}
                    max={400}
                    value={settings.max_graph_nodes}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        max_graph_nodes: Math.min(400, Math.max(30, Number(e.target.value) || 180)),
                      })
                    }
                    className="w-full rounded-xl border border-[#303A70] bg-[#141934] px-3 py-2 font-mono text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-3 border-t border-[#303A70] pt-4 text-xs">
                <label className="flex items-center justify-between gap-4 rounded-xl border border-[#25252D] bg-[#141934] px-4 py-3 cursor-pointer">
                  <div>
                    <div className="font-medium text-[#F0F2FF]">
                      Show Inferred Facts by Default in Knowledge Graph
                    </div>
                    <div className="text-[#AEB4D4]">
                      Include forward-chained rule conclusions alongside directly extracted edges
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.show_inferred_by_default}
                    onChange={(e) =>
                      setSettings({ ...settings, show_inferred_by_default: e.target.checked })
                    }
                    className="h-4 w-4 accent-[#7C83E8]"
                  />
                </label>

                <label className="flex items-center justify-between gap-4 rounded-xl border border-[#25252D] bg-[#141934] px-4 py-3 cursor-pointer">
                  <div>
                    <div className="font-medium text-[#F0F2FF]">
                      Automatically Run Forward Chaining During Ingestion
                    </div>
                    <div className="text-[#AEB4D4]">
                      Materialize fixpoint deductions immediately when new documents are uploaded
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.auto_forward_chain}
                    onChange={(e) =>
                      setSettings({ ...settings, auto_forward_chain: e.target.checked })
                    }
                    className="h-4 w-4 accent-[#7C83E8]"
                  />
                </label>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#7C83E8] px-4 py-2 text-xs font-semibold text-[#11152F] hover:bg-[#9DA5FF] disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? 'Saving...' : 'Save Settings'}
                </button>
              </div>
            </form>

            {/* Knowledge Base Maintenance */}
            <section className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-6 space-y-4">
              <div>
                <h2 className="font-display text-base font-semibold text-[#F0F2FF]">
                  Knowledge Base Maintenance &amp; Export
                </h2>
                <p className="mt-0.5 text-xs text-[#AEB4D4]">
                  Export the complete structured repository, re-materialize rules, or reset Q&amp;A logs
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleExportKb}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#303038] bg-[#252B5A] px-4 py-2 text-xs font-semibold text-[#F0F2FF] hover:bg-[#343C78]"
                >
                  <Download className="h-3.5 w-3.5 text-[#7C83E8]" />
                  Export Knowledge Base JSON
                </button>

                <button
                  type="button"
                  disabled={replaying}
                  onClick={handleRechainAll}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#2ECC71]/40 bg-[#2ECC71]/15 px-4 py-2 text-xs font-semibold text-[#34D399] hover:bg-[#2ECC71]/25 disabled:opacity-50"
                >
                  {replaying ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  Re-Run Forward Chaining Across All Docs
                </button>

                {!confirmClearHistory ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClearHistory(true)}
                    className="inline-flex items-center gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-400 hover:bg-red-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear Q&amp;A History
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-2 rounded-xl border border-red-500/40 bg-[#141934] px-3 py-1.5 text-xs">
                    <span className="text-red-400">Clear all logged questions?</span>
                    <button
                      type="button"
                      disabled={clearingHistory}
                      onClick={handleClearHistory}
                      className="rounded-lg bg-red-500 px-2.5 py-1 font-semibold text-white hover:bg-red-600"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearHistory(false)}
                      className="rounded-lg bg-[#252B5A] px-2.5 py-1 text-[#AEB4D4]"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
