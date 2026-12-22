import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Columns2,
  Download,
  Edit3,
  Eye,
  FileDown,
  ShieldAlert,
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
      <section className="card space-y-3 p-6 text-center">
        <h2 className="text-lg font-semibold text-white">No Tailored Resume Yet</h2>
        <p className="text-sm text-slate-400">Run the Tailor tab first to preview, edit, diff, and export ATS-friendly DOCX &amp; PDF files.</p>
        <button className="btn-primary mx-auto" onClick={() => setActiveTab('tailor')}>
          Go to Tailor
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
      <section className="card space-y-4 p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-white">Preview, Edit &amp; Export</h2>
            <p className="text-xs text-slate-400">
              {current.jobTitle} · Fact Check:{' '}
              <strong className={current.factReport.status === 'blocked' ? 'text-rose-300' : 'text-emerald-300'}>
                {current.factReport.status.toUpperCase()}
              </strong>{' '}
              · ATS Indicator: <strong>{current.atsReport.overall_score}/100</strong>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary text-xs" onClick={() => void handleExportDocx()}>
              <Download className="h-3.5 w-3.5" /> Export DOCX
            </button>
            <button className="btn-secondary text-xs" onClick={() => void handleExportPdf()}>
              <FileDown className="h-3.5 w-3.5" /> Export PDF
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
            {([
              ['preview', 'Preview', Eye],
              ['diff', 'Diff vs Master', Columns2],
              ['edit', 'Edit', Edit3],
            ] as const).map(([id, label, Icon]) => (
              <button
                key={id}
                onClick={() => setViewMode(id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  viewMode === id ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          <select
            className="input-field max-w-xs py-1.5 text-xs"
            value={current.templateId}
            onChange={(e) => void handleTemplateChange(e.target.value)}
          >
            {RESUME_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                Template: {t.name}
              </option>
            ))}
          </select>
        </div>

        {exportStatus && (
          <div
            className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
              exportStatus.roundTripOk
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
            }`}
          >
            {exportStatus.roundTripOk ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />}
            <div>
              <strong>{exportStatus.format.toUpperCase()} Round-Trip ATS Parse Check:</strong>{' '}
              {exportStatus.roundTripOk ? 'PASS' : 'REVIEW'} ({exportStatus.tokenPreservationPct}% tokens recovered, email{' '}
              {exportStatus.emailPreserved ? 'preserved' : 'missing'}).
              {exportStatus.findings.length > 0 && <div className="mt-1">{exportStatus.findings.join(' ')}</div>}
            </div>
          </div>
        )}

        {exportErr && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">{exportErr}</div>
        )}
      </section>

      {viewMode === 'preview' && (
        <article className="mx-auto max-w-3xl rounded-xl border border-slate-300 bg-white p-6 text-slate-900 shadow-xl md:p-10">
          <header className="border-b-2 pb-3" style={{ borderColor: `#${tmpl.accentHex}` }}>
            <h1
              className="text-2xl font-bold"
              style={{
                color: `#${tmpl.accentHex}`,
                fontFamily: tmpl.pdfFontFamily === 'serif' ? 'Georgia, serif' : 'Inter, sans-serif',
              }}
            >
              {candidateProfile.contact.full_name || 'Candidate Name'}
            </h1>
            <p className="mt-1 text-xs text-slate-600">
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
            className="mt-5 space-y-5 text-sm leading-relaxed"
            style={{ fontFamily: tmpl.pdfFontFamily === 'serif' ? 'Georgia, serif' : 'Inter, sans-serif' }}
          >
            {tmpl.sectionOrder.map((sec) => {
              if (sec === 'summary' && current.customized.summary.text.trim()) {
                return (
                  <section key={sec}>
                    <h2 className="border-b pb-0.5 text-xs font-bold uppercase tracking-wider" style={{ color: `#${tmpl.accentHex}`, borderColor: `#${tmpl.accentHex}` }}>
                      Summary
                    </h2>
                    <p className="mt-2 text-[13px]">{current.customized.summary.text}</p>
                  </section>
                );
              }
              if (sec === 'skills' && current.customized.skills_ordered.length > 0) {
                return (
                  <section key={sec}>
                    <h2 className="border-b pb-0.5 text-xs font-bold uppercase tracking-wider" style={{ color: `#${tmpl.accentHex}`, borderColor: `#${tmpl.accentHex}` }}>
                      Skills
                    </h2>
                    <p className="mt-2 text-[13px]">{current.customized.skills_ordered.map((s) => s.name).join(', ')}</p>
                  </section>
                );
              }
              if (sec === 'experience' && current.customized.experience.length > 0) {
                return (
                  <section key={sec}>
                    <h2 className="border-b pb-0.5 text-xs font-bold uppercase tracking-wider" style={{ color: `#${tmpl.accentHex}`, borderColor: `#${tmpl.accentHex}` }}>
                      Experience
                    </h2>
                    <div className="mt-2 space-y-3">
                      {current.customized.experience.map((e) => (
                        <div key={e.source_fact_id}>
                          <div className="flex flex-wrap justify-between gap-2 text-[13px] font-bold">
                            <span>{e.title ? `${e.title} — ${e.company}` : e.company}</span>
                            <span className="font-normal text-slate-600">{[e.start_date_raw, e.end_date_raw].filter(Boolean).join(' - ')}</span>
                          </div>
                          <ul className="mt-1 list-disc space-y-1 pl-5 text-[13px]">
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
                    <h2 className="border-b pb-0.5 text-xs font-bold uppercase tracking-wider" style={{ color: `#${tmpl.accentHex}`, borderColor: `#${tmpl.accentHex}` }}>
                      Projects
                    </h2>
                    <div className="mt-2 space-y-2.5">
                      {current.customized.projects.map((p) => (
                        <div key={p.source_fact_id}>
                          <div className="text-[13px] font-bold">{p.name}</div>
                          <ul className="mt-1 list-disc space-y-1 pl-5 text-[13px]">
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
                    <h2 className="border-b pb-0.5 text-xs font-bold uppercase tracking-wider" style={{ color: `#${tmpl.accentHex}`, borderColor: `#${tmpl.accentHex}` }}>
                      Education
                    </h2>
                    <ul className="mt-2 space-y-1 text-[13px]">
                      {current.customized.education.map((ed) => (
                        <li key={ed.fact_id}>{ed.degree && ed.degree !== ed.institution ? `${ed.degree}, ${ed.institution}` : ed.institution}</li>
                      ))}
                    </ul>
                  </section>
                );
              }
              if (sec === 'certifications' && current.customized.certifications.length > 0) {
                return (
                  <section key={sec}>
                    <h2 className="border-b pb-0.5 text-xs font-bold uppercase tracking-wider" style={{ color: `#${tmpl.accentHex}`, borderColor: `#${tmpl.accentHex}` }}>
                      Certifications
                    </h2>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px]">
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
      )}

      {viewMode === 'diff' && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="card space-y-3 p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Original Master Resume</h3>
            <p className="text-sm text-slate-300">{candidateProfile.summary?.raw_text || '(No summary)'}</p>
            <div className="space-y-2 border-t border-slate-800 pt-3 text-xs text-slate-300">
              {candidateProfile.experience.flatMap((e) => e.bullets).map((b) => (
                <div key={b.fact_id} className="rounded-lg bg-slate-950 p-2">
                  <span className="font-mono text-[10px] text-slate-500">[{b.fact_id}]</span> {b.raw_text}
                </div>
              ))}
            </div>
          </div>
          <div className="card space-y-3 border-indigo-500/40 p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-indigo-300">Tailored Version</h3>
            <p className="text-sm text-white">{current.customized.summary.text || '(No summary)'}</p>
            <div className="space-y-2 border-t border-slate-800 pt-3 text-xs text-slate-100">
              {current.customized.experience.flatMap((e) => e.bullets).map((b, i) => (
                <div key={i} className="rounded-lg bg-indigo-500/10 p-2">
                  <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] text-indigo-300">{b.change_type}</span>{' '}
                  {b.text}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {viewMode === 'edit' && (
        <section className="card space-y-5 p-5 md:p-6">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-400">
              Professional Summary (Live Fact-Checked)
            </label>
            <textarea
              className="input-field min-h-24 text-sm"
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
            <div key={exp.source_fact_id} className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <div className="text-sm font-semibold text-white">
                {exp.title ? `${exp.title} — ${exp.company}` : exp.company}{' '}
                <span className="text-xs font-normal text-slate-400">(immutable metadata)</span>
              </div>
              {exp.bullets.map((b, bi) => (
                <textarea
                  key={bi}
                  className="input-field min-h-16 text-xs"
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
