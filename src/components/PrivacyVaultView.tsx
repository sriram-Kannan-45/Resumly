import { useState } from 'react';
import { ShieldCheck, Trash2 } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export function PrivacyVaultView() {
  const {
    apiProfiles,
    candidateProfile,
    piiRedactionEnabled,
    keyStorageMode,
    updatePreferences,
    purgeAll,
  } = useAppStore();
  const [confirming, setConfirming] = useState(false);
  const [purged, setPurged] = useState(false);

  const handlePurge = async () => {
    await purgeAll();
    setConfirming(false);
    setPurged(true);
  };

  return (
    <div className="space-y-6">
      <section className="card space-y-4 p-5 md:p-6">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-emerald-400" />
          <div>
            <h2 className="text-lg font-semibold text-white">Privacy & Local Data Controls</h2>
            <p className="mt-1 text-sm text-slate-400">
              Resumly has <strong>no central database, no accounts, and no telemetry</strong>. Resume text leaves this device <strong>only</strong> when you explicitly invoke your configured model API endpoint.
            </p>
          </div>
        </div>

        <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <div>
            <div className="text-sm font-medium text-white">PII Redaction Before API Calls</div>
            <div className="text-xs text-slate-400">
              Replaces your name, email, phone, and profile URLs with tokens locally before sending to your model API.
            </div>
          </div>
          <input
            type="checkbox"
            className="h-5 w-5 accent-indigo-500"
            checked={piiRedactionEnabled}
            onChange={(e) => void updatePreferences({ piiRedactionEnabled: e.target.checked })}
          />
        </label>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-sm">
            <div className="text-xs text-slate-400">Key Storage Mode</div>
            <div className="mt-1 font-medium text-white">
              {keyStorageMode === 'session' ? 'Memory-Only (wiped on tab close)' : 'Encrypted AES-256-GCM Vault (IndexedDB)'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-sm">
            <div className="text-xs text-slate-400">Stored Locally</div>
            <div className="mt-1 font-medium text-white">
              {apiProfiles.length} API profile(s) · {candidateProfile ? '1 parsed resume' : 'No resume'}
            </div>
          </div>
        </div>
      </section>

      <section className="card space-y-4 border-rose-500/30 p-5 md:p-6">
        <h3 className="text-base font-semibold text-rose-200">Delete All Local Data & Keys</h3>
        <p className="text-sm text-slate-400">
          Clears all saved API profiles, encrypted keys, uploaded resume data, parsed facts, job descriptions, and ATS reports from this browser.
        </p>
        {!confirming ? (
          <button
            className="btn-secondary border-rose-500/40 text-rose-200 hover:bg-rose-500/20"
            onClick={() => {
              setPurged(false);
              setConfirming(true);
            }}
          >
            <Trash2 className="h-4 w-4" />
            Delete All Data
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <button
              className="btn-primary bg-rose-600 hover:bg-rose-500"
              onClick={() => void handlePurge()}
            >
              Confirm Permanent Wipe
            </button>
            <button className="btn-secondary" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        )}
        {purged && <p className="text-sm text-emerald-300">All local data and session keys have been cleared.</p>}
      </section>
    </div>
  );
}
