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

  const persistResult = async (
    result: Awaited<ReturnType<typeof customizeResumePipeline>>
  ) => {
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
    setMsg({ kind: 'ok', text: 'Reordered skills and bullets locally (0 API tokens, zero wording changed).' });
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
    setProgress({ stage: 'match', message: 'Starting customization pipeline...', pct: 5 });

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
        text: `Tailored via ${activeApi.modelId} (~${result.tokensUsedEst} est. tokens, repairs: ${result.repairCount}, reverted: ${result.revertedPaths.length}).`,
      });
    } catch (err) {
      setMsg({ kind: 'err', text: (err as Error).message });
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleConfirmSkill = async (term: string) => {
    await addVerifiedSkill(term);
    setMsg({
      kind: 'ok',
      text: `Added "${term}" as a user_verified skill in your master profile. Re-run Tailoring to include it.`,
    });
  };

  const ready = Boolean(candidateProfile && jdProfile);

  return (
    <div className="space-y-6">
      <section className="card space-y-4 p-5 md:p-6">
        <div>
          <h2 className="text-lg font-semibold text-white">Customize Resume (P03 → P08 Pipeline)</h2>
          <p className="mt-1 text-sm text-slate-400">
            Immutable fields (company, title, dates, education, certs) are injected strictly from your master resume. Every rewritten claim passes the 6-layer deterministic validator with automatic repair &amp; revert.
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
            <div className="text-slate-400">Master Resume</div>
            <div className="mt-1 font-medium text-white">
              {candidateProfile ? `${candidateProfile.label} (${candidateProfile.skills.length} skills)` : 'Missing — upload first'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
            <div className="text-slate-400">Target Job Description</div>
            <div className="mt-1 font-medium text-white">
              {jdProfile ? jdProfile.job_title : 'Missing — analyze JD first'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
            <div className="text-slate-400">Active Model API</div>
            <div className="mt-1 font-medium text-white">
              {activeApi && activeKey ? activeApi.modelId : 'Not unlocked'}
            </div>
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-300">
          <input
            type="checkbox"
            className="h-4 w-4 accent-indigo-500"
            checked={includeReview}
            onChange={(e) => setIncludeReview(e.target.checked)}
          />
          Run optional P08 quality &amp; readability review (extra API call)
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button
            className="btn-primary"
            disabled={!ready || running || !activeApi || !activeKey}
            onClick={() => void handleRunAi()}
          >
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            Tailor with AI ({activeApi?.modelId ?? 'API'})
          </button>
          <button className="btn-secondary" disabled={!ready || running} onClick={() => void handleRunDeterministic()}>
            <Wand2 className="h-4 w-4" />
            Instant Reorder (No API)
          </button>
          {running && (
            <button className="btn-secondary border-rose-500/40 text-rose-200" onClick={handleCancel}>
              <Square className="h-3.5 w-3.5" />
              Cancel
            </button>
          )}
        </div>

        {running && progress && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-indigo-300">
              <span>{progress.message}</span>
              <span>{progress.pct}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-indigo-500 transition-all duration-300"
                style={{ width: `${progress.pct}%` }}
              />
            </div>
          </div>
        )}

        {msg && (
          <div
            className={`rounded-xl border p-3 text-sm ${
              msg.kind === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
            }`}
          >
            {msg.text}
          </div>
        )}
      </section>

      {currentGen && (
        <section className="card space-y-5 p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldCheck
                className={`h-5 w-5 ${
                  currentGen.factReport.status === 'pass'
                    ? 'text-emerald-400'
                    : currentGen.factReport.status === 'warning'
                      ? 'text-amber-400'
                      : 'text-rose-400'
                }`}
              />
              <div>
                <h3 className="text-base font-semibold text-white">
                  Latest Version: {currentGen.jobTitle} ({currentGen.mode.toUpperCase()})
                </h3>
                <p className="text-xs text-slate-400">
                  Fact Check: <strong className="uppercase">{currentGen.factReport.status}</strong> · ATS Indicator:{' '}
                  <strong>{currentGen.atsReport.overall_score}/100</strong>
                </p>
              </div>
            </div>
            <button className="btn-primary text-xs" onClick={() => setActiveTab('export')}>
              Preview, Edit &amp; Export
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {currentGen.revertedPaths.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
              <div className="flex items-center gap-1.5 font-semibold text-amber-200">
                <AlertTriangle className="h-3.5 w-3.5" />
                Auto-Reverted to Original Text ({currentGen.revertedPaths.length})
              </div>
              <p className="mt-1">
                To prevent unverified claims, these paths reverted verbatim to your original resume: {currentGen.revertedPaths.join(', ')}
              </p>
            </div>
          )}

          {currentGen.factReport.violations.length > 0 ? (
            <div className="space-y-1.5">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Validation Notes ({currentGen.factReport.violations.length})
              </h4>
              {currentGen.factReport.violations.map((v, i) => (
                <div
                  key={i}
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    v.severity === 'critical'
                      ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                      : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                  }`}
                >
                  <strong>{v.code}</strong> ({v.target_path}): {v.message}
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
              <CheckCircle2 className="h-4 w-4" />
              All claims cite verified facts — zero hallucinations or drift detected.
            </div>
          )}

          {currentGen.customized.missing_skills.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Missing Skills (NOT Added Automatically)
              </h4>
              <div className="mt-2 flex flex-wrap gap-2">
                {currentGen.customized.missing_skills.map((ms, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-2 rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-200"
                  >
                    <span>
                      {ms.term} <span className="text-slate-500">({ms.requirement_level})</span>
                    </span>
                    <button
                      title="Only click if you genuinely possess this skill"
                      className="inline-flex items-center gap-0.5 rounded-full bg-indigo-600/30 px-2 py-0.5 text-[11px] text-indigo-200 hover:bg-indigo-600/50 cursor-pointer"
                      onClick={() => void handleConfirmSkill(ms.term)}
                    >
                      <Plus className="h-3 w-3" />I have this
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {currentGen.qualityNotes.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Quality &amp; Readability Notes (P08)</h4>
              <ul className="mt-1.5 space-y-1 text-xs text-slate-300">
                {currentGen.qualityNotes.map((n, i) => (
                  <li key={i}>• {n}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
