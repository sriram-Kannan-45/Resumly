import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Briefcase,
  CheckCircle2,
  FileText,
  GraduationCap,
  Loader2,
  Plus,
  ScanText,
  UploadCloud,
} from 'lucide-react';
import { runLocalOcrOnPdfFile } from '../core/parser/ocrFallback';
import { buildCandidateProfileFromText, parseResumeFile } from '../core/parser/resumeParser';
import { useAppStore } from '../store/useAppStore';
import { AtsScoreRing } from './AtsScoreRing';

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
      {/* Header + Dropzone */}
      <section className="card p-6 md:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold md:text-2xl" style={{ color: 'var(--text-primary)' }}>
              Master Resume Intake
            </h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Parsed 100% locally in your browser into immutable <code className="pill-accent rounded px-1.5 py-0.5 text-xs">fact_id</code> records before any AI call.
            </p>
          </div>
          <div className="card-subtle inline-grid grid-cols-2 gap-1 p-1">
            <button
              className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition"
              style={!pasteMode ? { background: 'var(--accent-solid)', color: '#fff' } : { color: 'var(--text-secondary)' }}
              onClick={() => setPasteMode(false)}
            >
              Upload File
            </button>
            <button
              className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition"
              style={pasteMode ? { background: 'var(--accent-solid)', color: '#fff' } : { color: 'var(--text-secondary)' }}
              onClick={() => setPasteMode(true)}
            >
              Paste Text
            </button>
          </div>
        </div>

        {pasteMode ? (
          <div className="mt-5 space-y-3">
            <textarea
              className="input-field min-h-52 font-mono text-xs leading-relaxed"
              placeholder="Paste your full resume text here..."
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
            />
            <button className="btn-primary" onClick={() => void handlePasteSubmit()}>
              <FileText className="h-4 w-4" />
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
            className="studio-canvas group mt-5 flex cursor-pointer flex-col items-center justify-center border-2 border-dashed px-6 py-12 text-center transition"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              className="hidden"
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
            <div
              className="flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg transition group-hover:scale-105"
              style={{
                background: 'linear-gradient(135deg, var(--accent-from), var(--accent-to))',
                boxShadow: '0 12px 24px -8px rgba(109, 94, 246, 0.7)',
              }}
            >
              {parsing ? <Loader2 className="h-6 w-6 animate-spin" /> : <UploadCloud className="h-6 w-6" />}
            </div>
            <p className="font-display mt-4 text-base font-bold" style={{ color: 'var(--text-primary)' }}>
              {ocrStatus ?? (parsing ? 'Extracting text & layout structure...' : 'Drop your resume here or click to browse')}
            </p>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Multi-column PDF XY-cut sorter · Zip-bomb &amp; XXE hardened · Max 15 MB
            </p>
            <div className="mt-4 flex gap-2">
              {['PDF', 'DOCX', 'TXT'].map((ext) => (
                <span key={ext} className="pill-neutral rounded-full px-3 py-1 font-mono text-[10px] font-semibold">
                  .{ext}
                </span>
              ))}
            </div>
          </div>
        )}

        {needsOcr && (
          <div className="pill-accent mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5 text-xs">
            <span className="font-medium">Scanned/image-only PDF detected. Run lazy-loaded local browser OCR?</span>
            <button className="btn-primary py-1.5 text-xs" disabled={parsing} onClick={() => void handleRunOcr()}>
              <ScanText className="h-3.5 w-3.5" />
              Run Local OCR
            </button>
          </div>
        )}

        {error && (
          <div className="pill-rose mt-4 flex items-start gap-2 rounded-xl p-3.5 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Parsed Candidate Profile Studio */}
      {candidateProfile && (
        <section className="card space-y-6 p-6 md:p-7">
          <div className="flex flex-wrap items-center justify-between gap-5">
            <div className="flex items-center gap-4">
              <AtsScoreRing
                score={Math.round(candidateProfile.extraction_confidence * 100)}
                size={84}
                strokeWidth={7}
                label="parse"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                    {candidateProfile.label}
                  </h3>
                  <span className="pill-neutral rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold uppercase">
                    {candidateProfile.source_file_type}
                  </span>
                </div>
                <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                  Review and adjust extracted details below. Original file never gets mutated.
                </p>
                <span
                  className={`mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    candidateProfile.extraction_confidence >= 0.75 ? 'pill-emerald' : 'pill-amber'
                  }`}
                >
                  {candidateProfile.extraction_confidence >= 0.75 ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <AlertTriangle className="h-3 w-3" />
                  )}
                  {candidateProfile.extraction_confidence >= 0.75 ? 'Verified Clean Extract' : 'Review Recommended'}
                </span>
              </div>
            </div>
          </div>

          {candidateProfile.extraction_warnings.length > 0 && (
            <div className="pill-amber rounded-xl p-3.5 text-xs">
              <div className="mb-1 flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" />
                Extraction Notes
              </div>
              <ul className="space-y-1 opacity-90">
                {candidateProfile.extraction_warnings.map((w, i) => (
                  <li key={i}>• {w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Editable Identity Strip */}
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Full Name
              </label>
              <input
                className="input-field"
                value={candidateProfile.contact.full_name}
                onChange={(e) => void updateCandidateContact({ full_name: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Email Address
              </label>
              <input
                className="input-field"
                value={candidateProfile.contact.email ?? ''}
                onChange={(e) => void updateCandidateContact({ email: e.target.value || null })}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Phone Number
              </label>
              <input
                className="input-field tabular-nums"
                value={candidateProfile.contact.phone ?? ''}
                onChange={(e) => void updateCandidateContact({ phone: e.target.value || null })}
              />
            </div>
          </div>

          {/* Skills Vault */}
          <div className="card-subtle p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Verified Skills Inventory ({candidateProfile.skills.length})
              </h4>
              <div className="flex gap-2">
                <input
                  className="input-field w-44 py-1.5 text-xs"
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
                <button className="btn-secondary py-1.5 text-xs" onClick={() => void handleAddSkill()}>
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {candidateProfile.skills.length === 0 ? (
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>No dedicated skills section parsed yet.</span>
              ) : (
                candidateProfile.skills.map((s) => (
                  <span
                    key={s.fact_id}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                      s.provenance === 'user_verified' ? 'pill-accent' : 'pill-neutral'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        s.provenance === 'user_verified' ? 'bg-violet-400' : 'bg-emerald-400'
                      }`}
                    />
                    {s.name}
                  </span>
                ))
              )}
            </div>
          </div>

          {/* Timeline Cards */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                <Briefcase className="h-3.5 w-3.5" />
                Experience ({candidateProfile.experience.length})
              </div>
              {candidateProfile.experience.map((e) => (
                <div key={e.fact_id} className="card-subtle p-4">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{e.company}</span>
                    <span className="pill-neutral shrink-0 rounded-md px-2 py-0.5 text-[10px] tabular-nums">
                      {[e.start_date_raw, e.end_date_raw].filter(Boolean).join(' – ') || 'Dates N/A'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                    {e.bullets.length} immutable bullet fact{e.bullets.length === 1 ? '' : 's'} indexed
                  </p>
                </div>
              ))}
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                <GraduationCap className="h-3.5 w-3.5" />
                Education ({candidateProfile.education.length}) &amp; Certs ({candidateProfile.certifications.length})
              </div>
              {candidateProfile.education.map((ed) => (
                <div key={ed.fact_id} className="card-subtle p-4 text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                  {ed.institution}
                </div>
              ))}
              {candidateProfile.certifications.map((c) => (
                <div key={c.fact_id} className="pill-accent flex items-center gap-2 rounded-xl p-3.5 text-xs font-medium">
                  <Award className="h-4 w-4 shrink-0" />
                  <span>{c.name}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
