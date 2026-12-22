import { useEffect } from 'react';
import { Briefcase, FileText, PlugZap, ShieldCheck } from 'lucide-react';
import { ApiSettingsView } from './components/ApiSettingsView';
import { JobAnalysisView } from './components/JobAnalysisView';
import { PrivacyVaultView } from './components/PrivacyVaultView';
import { ResumeUploadView } from './components/ResumeUploadView';
import { useAppStore, type ActiveTab } from './store/useAppStore';

const NAV_ITEMS: { id: ActiveTab; label: string; icon: typeof PlugZap }[] = [
  { id: 'api', label: 'Model API', icon: PlugZap },
  { id: 'resume', label: 'Resume', icon: FileText },
  { id: 'jd', label: 'JD & ATS', icon: Briefcase },
  { id: 'privacy', label: 'Privacy', icon: ShieldCheck },
];

export default function App() {
  const {
    activeTab,
    setActiveTab,
    hydrate,
    apiProfiles,
    activeApiProfileId,
    piiRedactionEnabled,
  } = useAppStore();

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const activeApi = apiProfiles.find((p) => p.id === activeApiProfileId);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 md:flex">
      {/* Desktop / Laptop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-800/80 bg-slate-950 p-5 md:flex">
        <div className="flex items-center gap-3">
          <img src="/icon.svg" alt="Resumly" className="h-9 w-9 rounded-xl" />
          <div>
            <h1 className="text-base font-bold tracking-tight text-white">Resumly</h1>
            <p className="text-[11px] text-slate-400">AutoApply AI · BYOK</p>
          </div>
        </div>

        <nav className="mt-8 space-y-1.5">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition cursor-pointer ${
                  active
                    ? 'bg-indigo-600/20 text-indigo-300 ring-1 ring-indigo-500/40'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            );
          })}
        </nav>

        <div className="mt-auto space-y-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs">
          <div className="font-medium text-slate-200">
            {activeApi ? activeApi.modelId : 'No API Connected'}
          </div>
          <div className="text-slate-400">
            PII Masking: <span className={piiRedactionEnabled ? 'text-emerald-300' : 'text-amber-300'}>{piiRedactionEnabled ? 'ON' : 'OFF'}</span>
          </div>
          <div className="text-[11px] text-slate-500">Zero local model · Any device</div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-h-screen flex-1 flex-col pb-20 md:pb-0">
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800/80 bg-slate-950/90 px-4 py-3 backdrop-blur md:px-8 md:py-4">
          <div className="flex items-center gap-2.5 md:hidden">
            <img src="/icon.svg" alt="Resumly" className="h-7 w-7 rounded-lg" />
            <span className="font-bold text-white">Resumly</span>
          </div>
          <div className="hidden text-sm font-semibold text-white md:block">
            {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-1 text-slate-300">
              {activeApi ? activeApi.label : 'API Setup Needed'}
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 p-4 md:p-8">
          {activeTab === 'api' && <ApiSettingsView />}
          {activeTab === 'resume' && <ResumeUploadView />}
          {activeTab === 'jd' && <JobAnalysisView />}
          {activeTab === 'privacy' && <PrivacyVaultView />}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-slate-800 bg-slate-950/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium ${
                active ? 'text-indigo-400' : 'text-slate-400'
              }`}
            >
              <Icon className="h-5 w-5" />
              {label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
