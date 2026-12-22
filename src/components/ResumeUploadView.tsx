import { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileText, Loader2, Plus, ScanText, UploadCloud } from 'lucide-react';
import { runLocalOcrOnPdfFile } from '../core/parser/ocrFallback';
import { buildCandidateProfileFromText, parseResumeFile } from '../core/parser/resumeParser';
import { useAppStore } from '../store/useAppStore';

export function ResumeUploadView() {
  const { candidateProfile, setCandidateProfile, addVerifiedSkill, updateCandidateContact } =
    useAppStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [parsing, setParsing] = useState(false);
  const [ocrStatus, setOcrStatus] = useState<string | null>(null);
  const [lastPdfFile, setLastPdfFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pasteMode, setPasteMode] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [newSkill, setNewSkill] = useState('');

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setOcrStatus(null);
    setParsing(true);
    setLastPdfFile(file.name.toLowerCase().endsWith('.pdf') ? file : null);
    try {
      const { profile } = await parseResumeFile(file);
      await setCandidateProfile(profile);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setParsing(false);
    }
  };

  const handleRunOcr = async () => {
    if (!lastPdfFile) return;
    setError(null);
    setParsing(true);
    try {
      const text = await runLocalOcrOnPdfFile(lastPdfFile, (pct, status) => {
        setOcrStatus(`${status} (${pct}%)`);
      });
      const profile = buildCandidateProfileFromText({
        rawText: text,
        fileName: lastPdfFile.name,
        fileType: 'pdf',
        extraWarnings: ['Extracted via local browser OCR — please review names, dates, and numbers carefully.'],
      });
      await setCandidateProfile(profile);
      setOcrStatus(null);
    } catch (err) {
      setError(`OCR failed: ${(err as Error).message}`);
      setOcrStatus(null);
    } finally {
      setParsing(false);
    }
  };

  const handlePasteSubmit = async () => {
    if (!pastedText.trim()) return;
    const profile = buildCandidateProfileFromText({
      rawText: pastedText,
      fileName: 'pasted_resume.txt',
      fileType: 'manual',
    });
    await setCandidateProfile(profile);
    setPasteMode(false);
    setPastedText('');
  };

  const handleAddSkill = async () => {
    if (!newSkill.trim()) return;
    await addVerifiedSkill(newSkill.trim());
    setNewSkill('');
  };

  const needsOcr =
    Boolean(lastPdfFile) &&
    Boolean(candidateProfile?.extraction_warnings.some((w) => w.startsWith('OCR_REQUIRED')));

  return (
    <div className="space-y-6">
      <section className="card p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-white">Upload Resume (Parsed Locally in Browser)</h2>
            <p className="mt-1 text-sm text-slate-400">
              Supports <strong>.pdf</strong>, <strong>.docx</strong>, and <strong>.txt</strong>. Files are parsed client-side into immutable <code className="text-indigo-300">fact_id</code> records before any AI call.
            </p>
          </div>
          <button className="btn-secondary text-xs" onClick={() => setPasteMode((v) => !v)}>
            {pasteMode ? 'Switch to File Upload' : 'Paste Text Instead'}
          </button>
        </div>

        {pasteMode ? (
          <div className="mt-4 space-y-3">
            <textarea
              className="input-field min-h-48 font-mono text-xs"
              placeholder="Paste your resume text here..."
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
            />
            <button className="btn-primary" onClick={() => void handlePasteSubmit()}>
              Parse Pasted Resume
            </button>
          </div>
        ) : (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void handleFile(e.dataTransfer.files[0]);
            }}
            onClick={() => fileRef.current?.click()}
            className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-700 bg-slate-950/60 px-6 py-10 text-center transition hover:border-indigo-500/70"
          >
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              className="hidden"
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
            {parsing ? <Loader2 className="h-9 w-9 animate-spin text-indigo-400" /> : <UploadCloud className="h-9 w-9 text-indigo-400" />}
            <p className="mt-3 text-sm font-medium text-white">
              {ocrStatus ?? (parsing ? 'Parsing document locally...' : 'Tap or drop PDF / DOCX / TXT here')}
            </p>
            <p className="mt-1 text-xs text-slate-500">Max 15 MB · Zip-bomb &amp; XXE hardened · Multi-column XY-cut sorter</p>
          </div>
        )}

        {needsOcr && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-200">
            <span>Scanned/image-only PDF detected. Run lazy-loaded local browser OCR?</span>
            <button className="btn-primary py-1.5 text-xs" disabled={parsing} onClick={() => void handleRunOcr()}>
              <ScanText className="h-3.5 w-3.5" />
              Run Local OCR
            </button>
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {candidateProfile && (
        <section className="card space-y-5 p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <FileText className="h-5 w-5 text-indigo-400" />
              <div>
                <h3 className="text-base font-semibold text-white">{candidateProfile.label}</h3>
                <p className="text-xs text-slate-400">
                  {candidateProfile.source_file_type.toUpperCase()} · Confidence:{' '}
                  <strong>{Math.round(candidateProfile.extraction_confidence * 100)}%</strong>
                </p>
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${
                candidateProfile.extraction_confidence >= 0.75
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              {candidateProfile.extraction_confidence >= 0.75 ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
              {candidateProfile.extraction_confidence >= 0.75 ? 'Clean Extract' : 'Review Recommended'}
            </span>
          </div>

          {candidateProfile.extraction_warnings.length > 0 && (
            <ul className="space-y-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              {candidateProfile.extraction_warnings.map((w, i) => (
                <li key={i}>• {w}</li>
              ))}
            </ul>
          )}

          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-slate-400">Full Name</label>
              <input
                className="input-field py-1.5 text-xs"
                value={candidateProfile.contact.full_name}
                onChange={(e) => void updateCandidateContact({ full_name: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Email</label>
              <input
                className="input-field py-1.5 text-xs"
                value={candidateProfile.contact.email ?? ''}
                onChange={(e) => void updateCandidateContact({ email: e.target.value || null })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Phone</label>
              <input
                className="input-field py-1.5 text-xs"
                value={candidateProfile.contact.phone ?? ''}
                onChange={(e) => void updateCandidateContact({ phone: e.target.value || null })}
              />
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Skills ({candidateProfile.skills.length})
              </h4>
              <div className="flex gap-2">
                <input
                  className="input-field w-44 py-1 text-xs"
                  placeholder="Add verified skill..."
                  value={newSkill}
                  onChange={(e) => setNewSkill(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddSkill();
                    }
                  }}
                />
                <button className="btn-secondary py-1 text-xs" onClick={() => void handleAddSkill()}>
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {candidateProfile.skills.length === 0 ? (
                <span className="text-xs text-slate-500">No dedicated skills section parsed.</span>
              ) : (
                candidateProfile.skills.map((s) => (
                  <span
                    key={s.fact_id}
                    className={`rounded-full border px-2.5 py-1 text-xs ${
                      s.provenance === 'user_verified'
                        ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200'
                        : 'border-slate-700 bg-slate-900 text-slate-200'
                    }`}
                  >
                    {s.name}
                  </span>
                ))
              )}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Experience Entries ({candidateProfile.experience.length})
              </h4>
              <div className="mt-2 space-y-2">
                {candidateProfile.experience.map((e) => (
                  <div key={e.fact_id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
                    <div className="font-semibold text-white">{e.company}</div>
                    <div className="text-slate-400">
                      {[e.start_date_raw, e.end_date_raw].filter(Boolean).join(' – ') || 'Dates unparsed'} · {e.bullets.length} bullet(s)
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Education ({candidateProfile.education.length}) · Certifications ({candidateProfile.certifications.length})
              </h4>
              <div className="mt-2 space-y-2">
                {candidateProfile.education.map((ed) => (
                  <div key={ed.fact_id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-200">
                    {ed.institution}
                  </div>
                ))}
                {candidateProfile.certifications.map((c) => (
                  <div key={c.fact_id} className="rounded-xl border border-indigo-500/20 bg-indigo-500/5 p-3 text-xs text-indigo-200">
                    {c.name}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
