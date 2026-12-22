import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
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
import { AtsScoreRing } from './AtsScoreRing';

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
    setActiveTab,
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
    setMsg({ kind: 'ok', text: 'Instant offline JD intelligence & ATS baseline complete (0 API tokens used).' });
  };

  const runAiAnalysis = async () => {
    setMsg(null);
    if (!jdRawText.trim()) {
      setMsg({ kind: 'err', text: 'Paste a Job Description first.' });
      return;
    }
    if (!activeApi || !activeKey) {
      setMsg({ kind: 'err', text: 'Configure & unlock an active API profile in the Model API tab first.' });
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
      <div className="grid gap-6 lg:grid-cols-5">
        {/* Left: JD Input Studio */}
        <section className="card space-y-4 p-6 lg:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
                Target Job Description
              </h2>
              <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                Separates mandatory vs optional requirements and computes baseline ATS alignment.
              </p>
            </div>
            {jdRawText.trim() && (
              <span className="pill-neutral rounded-full px-3 py-1 font-mono text-[11px] tabular-nums">
                ~{tokenEst} tokens
              </span>
            )}
          </div>

          <textarea
            className="input-field min-h-60 text-sm leading-relaxed"
            placeholder="Paste the full target Job Description (role title, responsibilities, required & preferred skills)..."
            value={jdRawText}
            onChange={(e) => setJdRawText(e.target.value)}
          />

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              className="btn-primary"
              disabled={loading || !activeApi || !activeKey}
              onClick={() => void runAiAnalysis()}
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              AI Analyze ({activeApi ? activeApi.modelId : 'Model API'})
            </button>
            <button className="btn-secondary" onClick={() => void runInstantAnalysis()}>
              <Zap className="h-4 w-4" />
              Instant Check (Free)
            </button>
            {candidateProfile && (
              <button className="btn-secondary text-xs" onClick={() => setShowRedacted((v) => !v)}>
                {showRedacted ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {showRedacted ? 'Hide' : 'Preview'} Redaction
              </button>
            )}
          </div>

          {showRedacted && redactedPreview && (
            <div className="pill-accent rounded-xl p-3.5 text-xs">
              <div className="mb-2 flex items-center gap-2 font-semibold">
                <ShieldCheck className="h-4 w-4" />
                Masked before API send ({redactedPreview.counts.names} name · {redactedPreview.counts.emails} email · {redactedPreview.counts.phones} phone · {redactedPreview.counts.urls} url)
              </div>
              <pre
                className="max-h-36 overflow-auto whitespace-pre-wrap rounded-lg p-2.5 font-mono text-[11px]"
                style={{ background: 'var(--bg-inset)', color: 'var(--text-secondary)' }}
              >
                {redactedPreview.redactedText.slice(0, 1200)}
              </pre>
            </div>
          )}

          {msg && (
            <div className={`rounded-xl p-3.5 text-sm ${msg.kind === 'ok' ? 'pill-emerald' : 'pill-amber'}`}>
              {msg.text}
            </div>
          )}
        </section>

        {/* Right: Parsed Intelligence */}
        <section className="card flex flex-col p-6 lg:col-span-2">
          <h3 className="font-display text-base font-bold" style={{ color: 'var(--text-primary)' }}>
            Extracted Requirements
          </h3>

          {!jdProfile ? (
            <div className="card-subtle mt-4 flex flex-1 flex-col items-center justify-center p-6 text-center">
              <Zap className="h-7 w-7 opacity-40" style={{ color: 'var(--text-muted)' }} />
              <p className="mt-2 text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                Awaiting JD Analysis
              </p>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                Click AI Analyze or Instant Check to inspect required vs optional skills.
              </p>
            </div>
          ) : (
            <div className="mt-4 flex-1 space-y-5">
              <div>
                <div className="font-display text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  {jdProfile.job_title}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <span className="pill-accent rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize">
                    {jdProfile.seniority}
                  </span>
                  {jdProfile.min_years_experience !== null && (
                    <span className="pill-neutral rounded-full px-2.5 py-0.5 text-[11px] tabular-nums">
                      {jdProfile.min_years_experience}+ yrs
                    </span>
                  )}
                </div>
              </div>

              <div>
                <h4 className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Mandatory Skills ({jdProfile.required_skills.length})
                </h4>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {jdProfile.required_skills.map((s, i) => (
                    <span key={i} className="pill-accent rounded-full px-2.5 py-1 text-xs font-medium">
                      {s.term}
                    </span>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Preferred / Bonus ({jdProfile.preferred_skills.length})
                </h4>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {jdProfile.preferred_skills.map((s, i) => (
                    <span key={i} className="pill-neutral rounded-full px-2.5 py-1 text-xs">
                      {s.term}
                    </span>
                  ))}
                </div>
              </div>

              {candidateProfile && (
                <button className="btn-primary mt-auto w-full text-xs" onClick={() => setActiveTab('tailor')}>
                  Continue to AI Tailor
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Visual ATS Dashboard */}
      {atsReport && (
        <section className="card space-y-6 p-6 md:p-7">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-5">
              <AtsScoreRing
                score={atsReport.overall_score}
                size={112}
                strokeWidth={10}
                label="ATS Index"
                sublabel={atsReport.band.replace('_', ' ').toUpperCase()}
              />
              <div>
                <h3 className="font-display text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  Compatibility Assessment
                </h3>
                <p className="mt-1 max-w-xl text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {atsReport.disclaimer}
                </p>
              </div>
            </div>
          </div>

          <div className="grid gap-3.5 md:grid-cols-2 lg:grid-cols-5">
            {([
              ['Keyword Relevance', atsReport.categories.keyword_relevance],
              ['Section Structure', atsReport.categories.section_structure],
              ['Skill Coverage', atsReport.categories.skill_coverage],
              ['Readability', atsReport.categories.document_readability],
              ['Completeness', atsReport.categories.content_completeness],
            ] as const).map(([label, cat]) => {
              const barColor =
                cat.score >= 80 ? '#10b981' : cat.score >= 65 ? '#7c6cf8' : cat.score >= 45 ? '#f59e0b' : '#f43f5e';
              return (
                <div key={label} className="card-subtle p-4">
                  <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    <span className="font-medium">{label}</span>
                    <span className="font-mono tabular-nums">{Math.round(cat.weight * 100)}%</span>
                  </div>
                  <div className="font-display mt-1.5 text-xl font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {cat.score}%
                  </div>
                  <div className="mt-2.5 h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--border-hairline)' }}>
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${cat.score}%`, background: barColor }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {atsReport.missing_keywords.length > 0 && (
            <div className="pill-amber rounded-xl p-4 text-xs">
              <div className="mb-1.5 flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4" />
                Missing Skills / Keywords (Kept Out of Resume Unless Verified)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {atsReport.missing_keywords.map((kw) => (
                  <span key={kw} className="rounded-full px-2.5 py-0.5 font-medium" style={{ background: 'rgba(245, 158, 11, 0.16)' }}>
                    {kw}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
