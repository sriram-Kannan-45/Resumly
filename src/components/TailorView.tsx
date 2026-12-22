import { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  Square,
  Wand2,
} from 'lucide-react';
import {
  customizeResumeDeterministic,
  customizeResumePipeline,
  type PipelineProgress,
} from '../core/customizer/pipeline';
import type { StoredGeneratedResume } from '../core/storage/db';
import { useAppStore } from '../store/useAppStore';
import { AtsScoreRing } from './AtsScoreRing';

const STAGE_CHIPS = [
  ['match', 'P03 Match'],
  ['summary', 'P04 Summary'],
  ['bullets', 'P05 Bullets'],
  ['validate', '6-Layer Audit'],
  ['repair', 'Repair'],
  ['review', 'P08 Review'],
  ['ats', 'ATS Index'],
] as const;

export function TailorView() {
  const {
    apiProfiles,
    activeApiProfileId,
    sessionKeys,
    candidateProfile,
    jdProfile,
    generatedResumes,
    activeGeneratedId,
    piiRedactionEnabled,
    addVerifiedSkill,
    saveGeneratedResume,
    setActiveTab,
  } = useAppStore();

  const activeApi = apiProfiles.find((p) => p.id === activeApiProfileId) ?? null;
  const activeKey = activeApi ? sessionKeys[activeApi.id] : undefined;
  const currentGen = generatedResumes.find((g) => g.id === activeGeneratedId) ?? null;

  const abortRef = useRef<AbortController | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<PipelineProgress | null>(null);
  const [includeReview, setIncludeReview] = useState(true);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const persistResult = async (result: Awaited<ReturnType<typeof customizeResumePipeline>>) => {
    if (!candidateProfile || !jdProfile) return;
    const now = new Date().toISOString();
    const record: StoredGeneratedResume = {
      id: result.customized.generation_id,
      profileId: candidateProfile.profile_id,
      jdId: jdProfile.jd_id,
      jobTitle: jdProfile.job_title,
      templateId: 'modern-sans',
      mode: result.mode,
      customized: result.customized,
      factReport: result.factReport,
      atsReport: result.atsReport,
      qualityNotes: result.qualityNotes,
      revertedPaths: result.revertedPaths,
      createdAt: now,
      updatedAt: now,
    };
    await saveGeneratedResume(record);
  };

  const handleRunDeterministic = async () => {
    setMsg(null);
    if (!candidateProfile || !jdProfile) {
      setMsg({ kind: 'err', text: 'Upload a resume and analyze a JD first.' });
      return;
    }
    const result = customizeResumeDeterministic(candidateProfile, jdProfile);
    await persistResult(result);
    setMsg({ kind: 'ok', text: 'Reordered verified skills & bullets locally (0 API tokens, zero wording altered).' });
  };

  const handleRunAi = async () => {
    setMsg(null);
    if (!candidateProfile || !jdProfile) {
      setMsg({ kind: 'err', text: 'Upload a resume and analyze a JD first.' });
      return;
    }
    if (!activeApi || !activeKey) {
      setMsg({ kind: 'err', text: 'Configure and unlock an API key in the Model API tab first.' });
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setProgress({ stage: 'match', message: 'Initializing tailoring pipeline...', pct: 5 });

    try {
      const result = await customizeResumePipeline({
        profile: candidateProfile,
        jd: jdProfile,
        apiProfile: activeApi,
        apiKey: activeKey,
        piiRedactionEnabled,
        includeQualityReview: includeReview,
        onProgress: setProgress,
        llmOptions: { signal: controller.signal },
      });
      await persistResult(result);
      setMsg({
        kind: 'ok',
        text: `Tailored via ${activeApi.modelId} (~${result.tokensUsedEst} est. tokens · repairs: ${result.repairCount} · auto-reverted: ${result.revertedPaths.length}).`,
      });
    } catch (err) {
      setMsg({ kind: 'err', text: (err as Error).message });
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const handleConfirmSkill = async (term: string) => {
    await addVerifiedSkill(term);
    setMsg({
      kind: 'ok',
      text: `Added "${term}" as user_verified in your master profile. Re-run Tailoring to weave it in.`,
    });
  };

  const ready = Boolean(candidateProfile && jdProfile);

  return (
    <div className="space-y-6">
      {/* Generation Console */}
      <section className="card relative overflow-hidden p-6 md:p-7">
        <div
          className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full blur-3xl opacity-20"
          style={{ background: 'linear-gradient(135deg, var(--accent-from), var(--accent-to))' }}
        />

        <div className="relative space-y-5">
          <div>
            <h2 className="font-display text-xl font-bold md:text-2xl" style={{ color: 'var(--text-primary)' }}>
              AI Customization Engine
            </h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Employer names, titles, dates, degrees, and certifications are locked verbatim by code. Every AI rewrite passes a 6-layer deterministic audit with automatic repair &amp; revert.
            </p>
          </div>

          {/* Readiness Matrix */}
          <div className="grid gap-3 md:grid-cols-3">
            {[
              {
                label: 'Master Resume',
                value: candidateProfile ? candidateProfile.label : 'Not uploaded',
                sub: candidateProfile ? `${candidateProfile.skills.length} verified skills` : 'Go to Resume tab',
                ok: Boolean(candidateProfile),
              },
              {
                label: 'Target Job Description',
                value: jdProfile ? jdProfile.job_title : 'Not analyzed',
                sub: jdProfile ? `${jdProfile.required_skills.length} required · ${jdProfile.preferred_skills.length} preferred` : 'Go to JD tab',
                ok: Boolean(jdProfile),
              },
              {
                label: 'Model API Key',
                value: activeApi && activeKey ? activeApi.modelId : 'Not unlocked',
                sub: activeApi && activeKey ? activeApi.label : 'Optional for Instant Reorder',
                ok: Boolean(activeApi && activeKey),
              },
            ].map((item) => (
              <div key={item.label} className="card-subtle p-4">
                <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  <span className="font-medium uppercase tracking-wider">{item.label}</span>
                  <span className={`h-2 w-2 rounded-full ${item.ok ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                </div>
                <div className="mt-1.5 truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {item.value}
                </div>
                <div className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {item.sub}
                </div>
              </div>
            ))}
          </div>

          {/* Tactile Toggle */}
          <div className="flex items-center justify-between gap-4 rounded-xl border px-4 py-3" style={{ background: 'var(--bg-inset)', borderColor: 'var(--border-hairline)' }}>
            <div>
              <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>Include P08 Editorial Quality Review</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Adds one extra API call for readability, verb repetition &amp; tone tips.</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={includeReview}
              data-on={includeReview}
              className="toggle-track"
              onClick={() => setIncludeReview((v) => !v)}
            >
              <span className="toggle-thumb" />
            </button>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              className="btn-primary"
              disabled={!ready || running || !activeApi || !activeKey}
              onClick={() => void handleRunAi()}
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              Tailor with {activeApi?.modelId ?? 'Model API'}
            </button>
            <button className="btn-secondary" disabled={!ready || running} onClick={() => void handleRunDeterministic()}>
              <Wand2 className="h-4 w-4" />
              Instant Reorder (Free)
            </button>
            {running && (
              <button className="btn-danger text-xs" onClick={() => abortRef.current?.abort()}>
                <Square className="h-3.5 w-3.5" />
                Cancel
              </button>
            )}
          </div>

          {/* Multi-Stage Live Visualizer */}
          {running && progress && (
            <div className="card-subtle space-y-3 p-4">
              <div className="flex items-center justify-between text-xs font-semibold" style={{ color: 'var(--accent-text)' }}>
                <span>{progress.message}</span>
                <span className="font-mono tabular-nums">{progress.pct}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full" style={{ background: 'var(--border-hairline)' }}>
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${progress.pct}%`,
                    background: 'linear-gradient(90deg, var(--accent-from), var(--accent-to))',
                  }}
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {STAGE_CHIPS.map(([id, label]) => (
                  <span
                    key={id}
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                      progress.stage === id ? 'pill-accent' : 'pill-neutral opacity-60'
                    }`}
                  >
                    {label}
                  </span>
                ))}
              </div>
            </div>
          )}

          {msg && (
            <div className={`rounded-xl p-3.5 text-sm ${msg.kind === 'ok' ? 'pill-emerald' : 'pill-amber'}`}>
              {msg.text}
            </div>
          )}
        </div>
      </section>

      {/* Latest Result Summary Card */}
      {currentGen && (
        <section className="card space-y-6 p-6 md:p-7">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <AtsScoreRing
                score={currentGen.atsReport.overall_score}
                size={88}
                strokeWidth={8}
                label="ATS"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                    {currentGen.jobTitle}
                  </h3>
                  <span className="pill-neutral rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold uppercase">
                    {currentGen.mode}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold uppercase ${
                      currentGen.factReport.status === 'pass'
                        ? 'pill-emerald'
                        : currentGen.factReport.status === 'warning'
                          ? 'pill-amber'
                          : 'pill-rose'
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Fact Audit: {currentGen.factReport.status}
                  </span>
                  <span style={{ color: 'var(--text-muted)' }}>
                    {currentGen.revertedPaths.length} auto-reverted
                  </span>
                </div>
              </div>
            </div>

            <button className="btn-primary text-xs" onClick={() => setActiveTab('export')}>
              Open Document Studio
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {currentGen.revertedPaths.length > 0 && (
            <div className="pill-amber rounded-xl p-4 text-xs">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4" />
                Hallucination Protection Triggered ({currentGen.revertedPaths.length} reverted verbatim)
              </div>
              <p className="mt-1 opacity-90">
                Unsupported edits reverted to original text: <span className="font-mono">{currentGen.revertedPaths.join(', ')}</span>
              </p>
            </div>
          )}

          {currentGen.factReport.violations.length === 0 ? (
            <div className="pill-emerald flex items-center gap-2 rounded-xl p-3.5 text-xs font-medium">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Every generated statement cites verified facts — zero invented skills, numbers, or dates detected.
            </div>
          ) : (
            <div className="space-y-2">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Audit Findings ({currentGen.factReport.violations.length})
              </h4>
              {currentGen.factReport.violations.map((v, i) => (
                <div
                  key={i}
                  className={`rounded-xl p-3 text-xs ${v.severity === 'critical' ? 'pill-rose' : 'pill-amber'}`}
                >
                  <strong className="font-mono">{v.code}</strong> · {v.target_path}: {v.message}
                </div>
              ))}
            </div>
          )}

          {currentGen.customized.missing_skills.length > 0 && (
            <div className="card-subtle p-4">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Skill Gaps — Not Added Automatically
              </h4>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                Click “I have this” only for genuine skills you want recorded as <code className="text-[11px]">user_verified</code>.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {currentGen.customized.missing_skills.map((ms, i) => (
                  <div
                    key={i}
                    className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs"
                    style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                  >
                    <span className="font-medium">{ms.term}</span>
                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>({ms.requirement_level})</span>
                    <button
                      className="pill-accent inline-flex cursor-pointer items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold transition hover:brightness-110"
                      onClick={() => void handleConfirmSkill(ms.term)}
                    >
                      <Plus className="h-2.5 w-2.5" />
                      I have this
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {currentGen.qualityNotes.length > 0 && (
            <div>
              <h4 className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Editorial Notes (P08)
              </h4>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                {currentGen.qualityNotes.map((n, i) => (
                  <div key={i} className="card-subtle p-3 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {n}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
