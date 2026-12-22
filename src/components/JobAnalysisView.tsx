import { useMemo, useState } from 'react';
import { AlertTriangle, Eye, EyeOff, Loader2, ShieldCheck, Sparkles } from 'lucide-react';
import {
  analyzeJobDescriptionDeterministic,
  evaluateAtsCompatibility,
} from '../core/ats/atsAnalyzer';
import { generateStructured } from '../core/llm/adapter';
import { estimateMessagesTokens } from '../core/llm/tokenEstimator';
import { redactPii } from '../core/privacy/piiRedactor';
import { buildJdExtractionPrompt, JD_EXTRACTION_JSON_SCHEMA } from '../core/prompts/templates';
import { JobDescriptionProfileSchema } from '../core/schemas';
import { useAppStore } from '../store/useAppStore';

export function JobAnalysisView() {
  const {
    apiProfiles,
    activeApiProfileId,
    sessionKeys,
    candidateProfile,
    jdRawText,
    jdProfile,
    atsReport,
    piiRedactionEnabled,
    setJdRawText,
    setJdAnalysis,
  } = useAppStore();

  const activeApi = apiProfiles.find((p) => p.id === activeApiProfileId) ?? null;
  const activeKey = activeApi ? sessionKeys[activeApi.id] : undefined;

  const [loading, setLoading] = useState(false);
  const [showRedacted, setShowRedacted] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const redactedPreview = useMemo(() => {
    if (!candidateProfile) return null;
    return redactPii(candidateProfile.raw_text, { candidateName: candidateProfile.contact.full_name });
  }, [candidateProfile]);

  const tokenEst = useMemo(() => {
    if (!jdRawText.trim()) return 0;
    return estimateMessagesTokens(buildJdExtractionPrompt(jdRawText));
  }, [jdRawText]);

  const runInstantAnalysis = async () => {
    setMsg(null);
    if (!jdRawText.trim()) {
      setMsg({ kind: 'err', text: 'Paste a Job Description first.' });
      return;
    }
    const jd = analyzeJobDescriptionDeterministic(jdRawText);
    const ats = candidateProfile ? evaluateAtsCompatibility(candidateProfile, jd) : null;
    await setJdAnalysis(jdRawText, jd, ats);
    setMsg({ kind: 'ok', text: 'Instant offline analysis complete (0 API tokens used).' });
  };

  const runAiAnalysis = async () => {
    setMsg(null);
    if (!jdRawText.trim()) {
      setMsg({ kind: 'err', text: 'Paste a Job Description first.' });
      return;
    }
    if (!activeApi || !activeKey) {
      setMsg({ kind: 'err', text: 'Configure & unlock an active API profile in the API tab first.' });
      return;
    }
    setLoading(true);
    try {
      const targetJdText = piiRedactionEnabled ? redactPii(jdRawText).redactedText : jdRawText;
      const messages = buildJdExtractionPrompt(targetJdText);
      const res = await generateStructured({
        profile: activeApi,
        apiKey: activeKey,
        messages,
        schema: JobDescriptionProfileSchema,
        jsonSchema: JD_EXTRACTION_JSON_SCHEMA,
        schemaName: 'job_description_profile',
        options: { temperature: 0.0, maxOutputTokens: 1200 },
      });
      const ats = candidateProfile ? evaluateAtsCompatibility(candidateProfile, res.data) : null;
      await setJdAnalysis(jdRawText, res.data, ats);
      setMsg({
        kind: 'ok',
        text: `Analyzed via ${activeApi.modelId} (Tier ${res.usedTier}, repairs: ${res.repairAttempts}, ${res.latencyMs}ms${res.usedRelay ? ', via relay' : ''}).`,
      });
    } catch (err) {
      setMsg({ kind: 'err', text: (err as Error).message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="card space-y-4 p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-white">Job Description & ATS Compatibility</h2>
            <p className="mt-1 text-sm text-slate-400">
              Analyze required vs preferred skills using <strong>any connected model API</strong> or instant deterministic matching.
            </p>
          </div>
          {jdRawText.trim() && (
            <span className="rounded-full bg-slate-800 px-3 py-1 font-mono text-xs text-slate-300">
              ~{tokenEst} est. input tokens
            </span>
          )}
        </div>

        <textarea
          className="input-field min-h-44 text-sm"
          placeholder="Paste the target Job Description here..."
          value={jdRawText}
          onChange={(e) => setJdRawText(e.target.value)}
        />

        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-primary" disabled={loading || !activeApi || !activeKey} onClick={() => void runAiAnalysis()}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            Analyze with {activeApi ? activeApi.modelId : 'Model API'}
          </button>
          <button className="btn-secondary" onClick={() => void runInstantAnalysis()}>
            Instant Check (No API Call)
          </button>
          {candidateProfile && (
            <button className="btn-secondary text-xs" onClick={() => setShowRedacted((v) => !v)}>
              {showRedacted ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {showRedacted ? 'Hide' : 'Preview'} PII Redaction
            </button>
          )}
        </div>

        {showRedacted && redactedPreview && (
          <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3 text-xs">
            <div className="mb-1.5 flex items-center gap-2 font-medium text-indigo-300">
              <ShieldCheck className="h-4 w-4" />
              Redacted preview (masked: {redactedPreview.counts.names} name, {redactedPreview.counts.emails} email, {redactedPreview.counts.phones} phone, {redactedPreview.counts.urls} url)
            </div>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-slate-300">
              {redactedPreview.redactedText.slice(0, 1200)}
            </pre>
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

      {jdProfile && (
        <section className="card space-y-4 p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-white">{jdProfile.job_title}</h3>
            <span className="rounded-md bg-slate-800 px-2.5 py-1 text-xs capitalize text-slate-300">
              {jdProfile.seniority}
              {jdProfile.min_years_experience !== null ? ` · ${jdProfile.min_years_experience}+ yrs` : ''}
            </span>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Required Skills ({jdProfile.required_skills.length})
              </h4>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {jdProfile.required_skills.map((s, i) => (
                  <span key={i} className="rounded-full border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-xs text-indigo-200">
                    {s.term}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Preferred / Optional ({jdProfile.preferred_skills.length})
              </h4>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {jdProfile.preferred_skills.map((s, i) => (
                  <span key={i} className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300">
                    {s.term}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {atsReport && (
        <section className="card space-y-4 p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-white">ATS Compatibility Assessment</h3>
              <p className="mt-0.5 text-xs text-slate-400">{atsReport.disclaimer}</p>
            </div>
            <div className="flex items-baseline gap-1 rounded-2xl border border-indigo-500/40 bg-indigo-500/10 px-4 py-2">
              <span className="text-2xl font-bold text-white">{atsReport.overall_score}</span>
              <span className="text-xs text-indigo-300">/100</span>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-5">
            {([
              ['Keyword Relevance', atsReport.categories.keyword_relevance],
              ['Section Structure', atsReport.categories.section_structure],
              ['Skill Coverage', atsReport.categories.skill_coverage],
              ['Readability', atsReport.categories.document_readability],
              ['Completeness', atsReport.categories.content_completeness],
            ] as const).map(([label, cat]) => (
              <div key={label} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-xs text-slate-400">{label}</div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-lg font-semibold text-white">{cat.score}%</span>
                  <span className="text-[11px] text-slate-500">w={Math.round(cat.weight * 100)}%</span>
                </div>
              </div>
            ))}
          </div>

          {atsReport.missing_keywords.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-amber-200">
                <AlertTriangle className="h-3.5 w-3.5" />
                Missing Skills / Keywords (NOT Added to Resume)
              </div>
              <p>{atsReport.missing_keywords.join(', ')}</p>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
