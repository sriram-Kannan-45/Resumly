import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Columns2,
  Download,
  Edit3,
  Eye,
  FileDown,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { evaluateAtsForCustomized } from '../core/ats/atsAnalyzer';
import { generateDocxBytes } from '../core/export/docxExporter';
import { generatePdfBytes } from '../core/export/pdfExporter';
import {
  verifyDocxRoundTrip,
  verifyPdfBasicIntegrity,
  type RoundTripResult,
} from '../core/export/roundTripCheck';
import type { CustomizedResume } from '../core/schemas';
import { getTemplateById, RESUME_TEMPLATES } from '../core/templates/catalog';
import { validateCustomizedResume } from '../core/validation/factValidator';
import { useAppStore } from '../store/useAppStore';

function triggerDownload(bytes: Uint8Array, fileName: string, mimeType: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PreviewEditExportView() {
  const {
    candidateProfile,
    jdProfile,
    generatedResumes,
    activeGeneratedId,
    updateGeneratedResume,
    setActiveTab,
  } = useAppStore();

  const current = generatedResumes.find((g) => g.id === activeGeneratedId) ?? null;
  const [viewMode, setViewMode] = useState<'preview' | 'diff' | 'edit'>('preview');
  const [exportStatus, setExportStatus] = useState<RoundTripResult | null>(null);
  const [exportErr, setExportErr] = useState<string | null>(null);

  const tmpl = useMemo(() => getTemplateById(current?.templateId ?? 'modern-sans'), [current?.templateId]);

  if (!candidateProfile || !current) {
    return (
      <section className="card space-y-4 p-10 text-center">
        <div
          className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl text-white"
          style={{ background: 'linear-gradient(135deg, var(--accent-from), var(--accent-to))' }}
        >
          <Sparkles className="h-5 w-5" />
        </div>
        <h2 className="font-display text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
          Document Studio is Waiting
        </h2>
        <p className="mx-auto max-w-md text-sm" style={{ color: 'var(--text-secondary)' }}>
          Generate a tailored version in the AI Tailor tab first to preview it on paper, compare side-by-side diffs, edit inline, and export ATS-clean DOCX &amp; PDF files.
        </p>
        <button className="btn-primary mx-auto" onClick={() => setActiveTab('tailor')}>
          Go to AI Tailor
        </button>
      </section>
    );
  }

  const applyEdit = async (nextCustomized: CustomizedResume) => {
    const jdTerms = jdProfile
      ? [...jdProfile.required_skills.map((s) => s.term), ...jdProfile.preferred_skills.map((s) => s.term)]
      : [];
    const factReport = validateCustomizedResume(candidateProfile, nextCustomized, jdTerms);
    const atsReport = jdProfile
      ? evaluateAtsForCustomized(candidateProfile, nextCustomized, jdProfile)
      : current.atsReport;
    await updateGeneratedResume({
      ...current,
      customized: nextCustomized,
      factReport,
      atsReport,
    });
  };

  const handleTemplateChange = async (templateId: string) => {
    await updateGeneratedResume({ ...current, templateId });
  };

  const safeBaseName = (candidateProfile.contact.full_name || 'resume')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 40);

  const handleExportDocx = async () => {
    setExportErr(null);
    try {
      const bytes = await generateDocxBytes(candidateProfile, current.customized, current.templateId);
      const check = await verifyDocxRoundTrip(bytes, candidateProfile, current.customized);
      setExportStatus(check);
      triggerDownload(
        bytes,
        `${safeBaseName}_${current.templateId}.docx`,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
    } catch (err) {
      setExportErr((err as Error).message);
    }
  };

  const handleExportPdf = async () => {
    setExportErr(null);
    try {
      const bytes = await generatePdfBytes(candidateProfile, current.customized, current.templateId);
      const check = await verifyPdfBasicIntegrity(bytes, candidateProfile, current.customized);
      setExportStatus(check);
      triggerDownload(bytes, `${safeBaseName}_${current.templateId}.pdf`, 'application/pdf');
    } catch (err) {
      setExportErr((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      {/* Studio Toolbar + Template Gallery */}
      <section className="card space-y-5 p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
              {current.jobTitle}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`rounded-full px-2.5 py-0.5 font-semibold uppercase ${
                  current.factReport.status === 'pass'
                    ? 'pill-emerald'
                    : current.factReport.status === 'warning'
                      ? 'pill-amber'
                      : 'pill-rose'
                }`}
              >
                Fact: {current.factReport.status}
              </span>
              <span className="pill-accent rounded-full px-2.5 py-0.5 font-semibold tabular-nums">
                ATS {current.atsReport.overall_score}/100
              </span>
              <span className="pill-neutral rounded-full px-2.5 py-0.5 uppercase">
                {current.mode}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button className="btn-primary text-xs" onClick={() => void handleExportDocx()}>
              <Download className="h-3.5 w-3.5" />
              Download DOCX
            </button>
            <button className="btn-secondary text-xs" onClick={() => void handleExportPdf()}>
              <FileDown className="h-3.5 w-3.5" />
              Download PDF
            </button>
          </div>
        </div>

        {/* Mini Wireframe Template Picker */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {RESUME_TEMPLATES.map((t) => {
            const selected = t.id === current.templateId;
            return (
              <button
                key={t.id}
                onClick={() => void handleTemplateChange(t.id)}
                className={`card-interactive flex cursor-pointer items-center gap-3 p-3 text-left ${selected ? 'card-selected' : ''}`}
              >
                {/* Tiny Realistic Wireframe Thumbnail */}
                <div className="flex h-12 w-9 shrink-0 flex-col gap-1 rounded border border-slate-300 bg-white p-1.5 shadow-sm">
                  <div className="h-1.5 w-4/5 rounded-sm" style={{ background: `#${t.accentHex}` }} />
                  <div className="h-0.5 w-full bg-slate-300" />
                  <div className="mt-0.5 h-1 w-2/3 rounded-sm" style={{ background: `#${t.accentHex}`, opacity: 0.7 }} />
                  <div className="h-0.5 w-full bg-slate-200" />
                  <div className="h-0.5 w-5/6 bg-slate-200" />
                  <div className="mt-0.5 h-1 w-1/2 rounded-sm" style={{ background: `#${t.accentHex}`, opacity: 0.7 }} />
                  <div className="h-0.5 w-full bg-slate-200" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {t.name}
                  </div>
                  <div className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {t.pdfFontFamily === 'serif' ? 'Serif · ATS-Safe' : 'Sans · ATS-Safe'}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Mode Segmented Switch */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="card-subtle inline-flex gap-1 p-1">
            {([
              ['preview', 'Studio Preview', Eye],
              ['diff', 'Diff vs Master', Columns2],
              ['edit', 'Inline Editor', Edit3],
            ] as const).map(([id, label, Icon]) => (
              <button
                key={id}
                onClick={() => setViewMode(id)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition"
                style={
                  viewMode === id
                    ? { background: 'var(--accent-solid)', color: '#ffffff' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Single-column linear flow · No layout tables · Selectable fonts
          </span>
        </div>

        {exportStatus && (
          <div
            className={`flex items-start gap-2 rounded-xl p-3.5 text-xs ${
              exportStatus.roundTripOk ? 'pill-emerald' : 'pill-amber'
            }`}
          >
            {exportStatus.roundTripOk ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <div>
              <strong>{exportStatus.format.toUpperCase()} Round-Trip ATS Parse Check:</strong>{' '}
              {exportStatus.roundTripOk ? 'PASS' : 'REVIEW'} · {exportStatus.tokenPreservationPct}% tokens recovered · email{' '}
              {exportStatus.emailPreserved ? 'preserved' : 'missing'}.
              {exportStatus.findings.length > 0 && <div className="mt-1 opacity-90">{exportStatus.findings.join(' ')}</div>}
            </div>
          </div>
        )}

        {exportErr && <div className="pill-rose rounded-xl p-3 text-xs">{exportErr}</div>}
      </section>

      {/* Authentic Dot-Grid Paper Studio Canvas */}
      {viewMode === 'preview' && (
        <div className="studio-canvas p-4 sm:p-8 md:p-12">
          <article className="paper-sheet mx-auto max-w-[780px] rounded-md bg-white p-7 text-slate-900 sm:p-12">
            <header className="border-b-2 pb-3.5" style={{ borderColor: `#${tmpl.accentHex}` }}>
              <h1
                className="text-[26px] font-bold tracking-tight"
                style={{
                  color: `#${tmpl.accentHex}`,
                  fontFamily: tmpl.pdfFontFamily === 'serif' ? 'Georgia, serif' : 'Inter, sans-serif',
                }}
              >
                {candidateProfile.contact.full_name || 'Candidate Name'}
              </h1>
              <p className="mt-1.5 text-[12px] text-slate-600">
                {[
                  candidateProfile.contact.email,
                  candidateProfile.contact.phone,
                  candidateProfile.contact.location,
                  ...candidateProfile.contact.links.map((l) => l.url),
                ]
                  .filter(Boolean)
                  .join('  |  ')}
              </p>
            </header>

            <div
              className="mt-6 space-y-5 leading-relaxed"
              style={{ fontFamily: tmpl.pdfFontFamily === 'serif' ? 'Georgia, serif' : 'Inter, sans-serif' }}
            >
              {tmpl.sectionOrder.map((sec) => {
                if (sec === 'summary' && current.customized.summary.text.trim()) {
                  return (
                    <section key={sec}>
                      <h2
                        className="border-b pb-0.5 text-[11px] font-bold uppercase tracking-[0.14em]"
                        style={{ color: `#${tmpl.accentHex}`, borderColor: `#${tmpl.accentHex}` }}
                      >
                        Summary
                      </h2>
                      <p className="mt-2 text-[13px] text-slate-800">{current.customized.summary.text}</p>
                    </section>
                  );
                }
                if (sec === 'skills' && current.customized.skills_ordered.length > 0) {
                  return (
                    <section key={sec}>
                      <h2
                        className="border-b pb-0.5 text-[11px] font-bold uppercase tracking-[0.14em]"
                        style={{ color: `#${tmpl.accentHex}`, borderColor: `#${tmpl.accentHex}` }}
                      >
                        Skills
                      </h2>
                      <p className="mt-2 text-[13px] text-slate-800">
                        {current.customized.skills_ordered.map((s) => s.name).join(' · ')}
                      </p>
                    </section>
                  );
                }
                if (sec === 'experience' && current.customized.experience.length > 0) {
                  return (
                    <section key={sec}>
                      <h2
                        className="border-b pb-0.5 text-[11px] font-bold uppercase tracking-[0.14em]"
                        style={{ color: `#${tmpl.accentHex}`, borderColor: `#${tmpl.accentHex}` }}
                      >
                        Experience
                      </h2>
                      <div className="mt-2.5 space-y-3.5">
                        {current.customized.experience.map((e) => (
                          <div key={e.source_fact_id}>
                            <div className="flex flex-wrap justify-between gap-2 text-[13.5px] font-bold text-slate-900">
                              <span>{e.title ? `${e.title} — ${e.company}` : e.company}</span>
                              <span className="text-[12px] font-normal text-slate-500">
                                {[e.start_date_raw, e.end_date_raw].filter(Boolean).join(' – ')}
                              </span>
                            </div>
                            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[13px] text-slate-800">
                              {e.bullets.map((b, i) => (
                                <li key={i}>{b.text}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </section>
                  );
                }
                if (sec === 'projects' && current.customized.projects.length > 0) {
                  return (
                    <section key={sec}>
                      <h2
                        className="border-b pb-0.5 text-[11px] font-bold uppercase tracking-[0.14em]"
                        style={{ color: `#${tmpl.accentHex}`, borderColor: `#${tmpl.accentHex}` }}
                      >
                        Projects
                      </h2>
                      <div className="mt-2.5 space-y-3">
                        {current.customized.projects.map((p) => (
                          <div key={p.source_fact_id}>
                            <div className="text-[13.5px] font-bold text-slate-900">{p.name}</div>
                            <ul className="mt-1 list-disc space-y-1 pl-5 text-[13px] text-slate-800">
                              {p.bullets.map((b, i) => (
                                <li key={i}>{b.text}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </section>
                  );
                }
                if (sec === 'education' && current.customized.education.length > 0) {
                  return (
                    <section key={sec}>
                      <h2
                        className="border-b pb-0.5 text-[11px] font-bold uppercase tracking-[0.14em]"
                        style={{ color: `#${tmpl.accentHex}`, borderColor: `#${tmpl.accentHex}` }}
                      >
                        Education
                      </h2>
                      <ul className="mt-2 space-y-1 text-[13px] text-slate-800">
                        {current.customized.education.map((ed) => (
                          <li key={ed.fact_id}>
                            {ed.degree && ed.degree !== ed.institution ? `${ed.degree}, ${ed.institution}` : ed.institution}
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                }
                if (sec === 'certifications' && current.customized.certifications.length > 0) {
                  return (
                    <section key={sec}>
                      <h2
                        className="border-b pb-0.5 text-[11px] font-bold uppercase tracking-[0.14em]"
                        style={{ color: `#${tmpl.accentHex}`, borderColor: `#${tmpl.accentHex}` }}
                      >
                        Certifications
                      </h2>
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] text-slate-800">
                        {current.customized.certifications.map((c) => (
                          <li key={c.fact_id}>{[c.name, c.issuer, c.date_raw].filter(Boolean).join(' — ')}</li>
                        ))}
                      </ul>
                    </section>
                  );
                }
                return null;
              })}
            </div>
          </article>
        </div>
      )}

      {/* Side-by-Side Diff */}
      {viewMode === 'diff' && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="card space-y-4 p-6">
            <span className="pill-neutral inline-block rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-wider">
              Original Master Resume
            </span>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {candidateProfile.summary?.raw_text || '(No summary)'}
            </p>
            <div className="space-y-2 border-t pt-4" style={{ borderColor: 'var(--border-hairline)' }}>
              {candidateProfile.experience.flatMap((e) => e.bullets).map((b) => (
                <div key={b.fact_id} className="card-subtle p-3 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  <span className="mr-1.5 font-mono text-[10px] opacity-60">[{b.fact_id}]</span>
                  {b.raw_text}
                </div>
              ))}
            </div>
          </div>

          <div className="card space-y-4 p-6" style={{ borderColor: 'var(--accent-border)' }}>
            <span className="pill-accent inline-block rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-wider">
              Tailored Version
            </span>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-primary)' }}>
              {current.customized.summary.text || '(No summary)'}
            </p>
            <div className="space-y-2 border-t pt-4" style={{ borderColor: 'var(--border-hairline)' }}>
              {current.customized.experience.flatMap((e) => e.bullets).map((b, i) => (
                <div key={i} className="pill-accent rounded-xl p-3 text-xs leading-relaxed">
                  <span className="mr-1.5 rounded bg-black/20 px-1.5 py-0.5 font-mono text-[10px] uppercase">
                    {b.change_type}
                  </span>
                  {b.text}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Live Inline Editor */}
      {viewMode === 'edit' && (
        <section className="card space-y-5 p-6 md:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold" style={{ color: 'var(--text-primary)' }}>
              Live Editor — Auto Fact &amp; ATS Re-Check
            </h3>
            <span className="pill-emerald rounded-full px-3 py-1 text-[11px] font-semibold tabular-nums">
              Live ATS {current.atsReport.overall_score}/100 · {current.factReport.status.toUpperCase()}
            </span>
          </div>

          <div>
            <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Professional Summary
            </label>
            <textarea
              className="input-field min-h-24 text-sm leading-relaxed"
              value={current.customized.summary.text}
              onChange={(e) =>
                void applyEdit({
                  ...current.customized,
                  summary: { ...current.customized.summary, text: e.target.value },
                })
              }
            />
          </div>

          {current.customized.experience.map((exp, ei) => (
            <div key={exp.source_fact_id} className="card-subtle space-y-2.5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {exp.title ? `${exp.title} — ${exp.company}` : exp.company}
                </span>
                <span className="pill-neutral rounded-full px-2.5 py-0.5 text-[10px] font-medium">
                  Immutable header metadata
                </span>
              </div>
              {exp.bullets.map((b, bi) => (
                <textarea
                  key={bi}
                  className="input-field min-h-16 text-xs leading-relaxed"
                  value={b.text}
                  onChange={(e) => {
                    const nextExp = [...current.customized.experience];
                    const nextBullets = [...nextExp[ei].bullets];
                    nextBullets[bi] = { ...nextBullets[bi], text: e.target.value, change_type: 'rephrased' };
                    nextExp[ei] = { ...nextExp[ei], bullets: nextBullets };
                    void applyEdit({ ...current.customized, experience: nextExp });
                  }}
                />
              ))}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
