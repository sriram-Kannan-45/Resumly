import { Clock, ExternalLink, Trash2 } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export function HistoryView() {
  const { generatedResumes, activeGeneratedId, setActiveGeneratedId, deleteGeneratedResume, setActiveTab } =
    useAppStore();

  const openVersion = (id: string) => {
    setActiveGeneratedId(id);
    setActiveTab('export');
  };

  return (
    <div className="space-y-6">
      <section className="card p-5 md:p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-white">Resume Version History ({generatedResumes.length})</h2>
            <p className="mt-1 text-sm text-slate-400">
              Every job-specific version is stored separately — your original master resume always remains untouched.
            </p>
          </div>
        </div>

        {generatedResumes.length === 0 ? (
          <p className="mt-4 text-sm text-slate-400">No tailored versions saved yet. Generate one from the Tailor tab.</p>
        ) : (
          <div className="mt-5 space-y-3">
            {generatedResumes.map((item) => {
              const active = item.id === activeGeneratedId;
              return (
                <div
                  key={item.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
                    active ? 'border-indigo-500/50 bg-indigo-500/5' : 'border-slate-800 bg-slate-950/60'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-white">{item.jobTitle}</span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] uppercase text-slate-300">
                        {item.mode}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-medium uppercase ${
                          item.factReport.status === 'pass'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : item.factReport.status === 'warning'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        Fact: {item.factReport.status}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {new Date(item.updatedAt).toLocaleString()}
                      </span>
                      <span>ATS: {item.atsReport.overall_score}/100</span>
                      <span>Template: {item.templateId}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button className="btn-primary text-xs" onClick={() => openVersion(item.id)}>
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open
                    </button>
                    <button
                      className="btn-secondary text-xs text-rose-300 hover:border-rose-500/40"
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
    </div>
  );
}
