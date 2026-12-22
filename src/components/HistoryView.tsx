import { Clock, ExternalLink, History, Trash2 } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { AtsScoreRing } from './AtsScoreRing';

export function HistoryView() {
  const { generatedResumes, activeGeneratedId, setActiveGeneratedId, deleteGeneratedResume, setActiveTab } =
    useAppStore();

  const openVersion = (id: string) => {
    setActiveGeneratedId(id);
    setActiveTab('export');
  };

  return (
    <section className="card p-6 md:p-7">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
            Version Library
          </h2>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
            Every tailored application draft lives here independently — your master resume is never overwritten.
          </p>
        </div>
        <span className="pill-neutral rounded-full px-3 py-1 font-mono text-xs tabular-nums">
          {generatedResumes.length} saved
        </span>
      </div>

      {generatedResumes.length === 0 ? (
        <div className="card-subtle mt-6 p-12 text-center">
          <History className="mx-auto h-8 w-8 opacity-40" style={{ color: 'var(--text-muted)' }} />
          <p className="font-display mt-3 text-base font-bold" style={{ color: 'var(--text-secondary)' }}>
            No tailored versions yet
          </p>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            Generate a job-specific resume from the AI Tailor tab to start building your library.
          </p>
        </div>
      ) : (
        <div className="mt-6 grid gap-3.5 md:grid-cols-2">
          {generatedResumes.map((item) => {
            const active = item.id === activeGeneratedId;
            return (
              <div
                key={item.id}
                className={`card-interactive flex items-center gap-4 p-4 ${active ? 'card-selected' : ''}`}
              >
                <AtsScoreRing
                  score={item.atsReport.overall_score}
                  size={64}
                  strokeWidth={6}
                  label="ATS"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {item.jobTitle}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="pill-neutral rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold uppercase">
                      {item.mode}
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        item.factReport.status === 'pass'
                          ? 'pill-emerald'
                          : item.factReport.status === 'warning'
                            ? 'pill-amber'
                            : 'pill-rose'
                      }`}
                    >
                      Fact: {item.factReport.status}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    <Clock className="h-3 w-3" />
                    <span className="truncate tabular-nums">{new Date(item.updatedAt).toLocaleString()}</span>
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <button className="btn-primary px-3 py-1.5 text-xs" onClick={() => openVersion(item.id)}>
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open
                  </button>
                  <button
                    className="btn-danger px-3 py-1.5 text-xs"
                    aria-label={`Delete ${item.jobTitle}`}
                    onClick={() => void deleteGeneratedResume(item.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
