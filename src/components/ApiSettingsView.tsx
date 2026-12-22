import { useMemo, useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, Lock, PlugZap, Trash2, AlertTriangle } from 'lucide-react';
import { probeCapabilities } from '../core/llm/adapter';
import { getPresetById, PROVIDER_PRESETS } from '../core/llm/presets';
import type { ApiProfile, RoutingMode } from '../core/llm/types';
import { useAppStore } from '../store/useAppStore';

export function ApiSettingsView() {
  const {
    apiProfiles,
    activeApiProfileId,
    sessionKeys,
    keyStorageMode,
    defaultRelayUrl,
    saveApiProfile,
    unlockVaultKey,
    updateApiCapabilities,
    deleteApiProfile,
    setActiveApiProfile,
    updatePreferences,
    setLastError,
  } = useAppStore();

  const [presetId, setPresetId] = useState('openai');
  const preset = useMemo(() => getPresetById(presetId), [presetId]);

  const [label, setLabel] = useState(preset.label);
  const [baseUrl, setBaseUrl] = useState(preset.defaultBaseUrl);
  const [modelId, setModelId] = useState(preset.exampleModel);
  const [authHeader, setAuthHeader] = useState(preset.authHeader);
  const [authPrefix, setAuthPrefix] = useState(preset.authPrefix);
  const [apiKey, setApiKey] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [routingMode, setRoutingMode] = useState<RoutingMode>('auto');
  const [relayUrl, setRelayUrl] = useState(defaultRelayUrl);
  const [unlockPass, setUnlockPass] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const handlePresetChange = (nextId: string) => {
    const p = getPresetById(nextId);
    setPresetId(nextId);
    setLabel(p.label);
    setBaseUrl(p.defaultBaseUrl);
    setModelId(p.exampleModel);
    setAuthHeader(p.authHeader);
    setAuthPrefix(p.authPrefix);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    if (!baseUrl.trim() || !modelId.trim()) {
      setStatusMsg({ kind: 'err', text: 'Base URL and Model ID are required.' });
      return;
    }
    if (keyStorageMode === 'vault' && apiKey.trim() && passphrase.trim().length < 4) {
      setStatusMsg({ kind: 'err', text: 'Enter a vault passphrase (min 4 chars) to encrypt your key.' });
      return;
    }

    const now = new Date().toISOString();
    const profile: ApiProfile = {
      id: `api_${Date.now().toString(36)}`,
      label: label.trim() || preset.label,
      presetId,
      kind: preset.kind,
      baseUrl: baseUrl.trim(),
      modelId: modelId.trim(),
      authHeader: authHeader.trim() || 'Authorization',
      authPrefix,
      routingMode,
      relayUrl: relayUrl.trim() || '/v1/relay/chat',
      timeoutMs: 90_000,
      maxRetries: 2,
      isDefault: true,
      createdAt: now,
      updatedAt: now,
    };

    try {
      await saveApiProfile(profile, apiKey, passphrase);
      setApiKey('');
      setPassphrase('');
      setStatusMsg({ kind: 'ok', text: `Saved "${profile.label}" (${profile.modelId}). Run Test Connection to auto-detect JSON tier.` });
    } catch (err) {
      setStatusMsg({ kind: 'err', text: (err as Error).message });
    }
  };

  const handleProbe = async (profile: ApiProfile) => {
    setStatusMsg(null);
    const key = sessionKeys[profile.id];
    if (!key) {
      setStatusMsg({ kind: 'err', text: 'API key is not unlocked in memory for this session. Re-enter or unlock it below.' });
      return;
    }
    setTestingId(profile.id);
    try {
      const caps = await probeCapabilities(profile, key);
      await updateApiCapabilities(profile.id, caps);
      setStatusMsg({
        kind: caps.reachable ? 'ok' : 'err',
        text: caps.reachable
          ? `Connected! JSON Tier ${caps.jsonTier} verified in ${caps.latencyMs}ms.`
          : `Reached endpoint, but probe could not confirm JSON output: ${caps.notes.join(' | ')}`,
      });
    } catch (err) {
      const msg = (err as Error).message;
      setLastError(msg);
      setStatusMsg({ kind: 'err', text: msg });
    } finally {
      setTestingId(null);
    }
  };

  const handleUnlock = async (profileId: string) => {
    const ok = await unlockVaultKey(profileId, unlockPass);
    if (ok) {
      setUnlockPass('');
      setStatusMsg({ kind: 'ok', text: 'Key decrypted into session memory.' });
    } else {
      setStatusMsg({ kind: 'err', text: 'Wrong passphrase or no encrypted key saved for this profile.' });
    }
  };

  return (
    <div className="space-y-6">
      <section className="card p-5 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-white">Connect Any Model API (BYOK)</h2>
            <p className="mt-1 text-sm text-slate-400">
              No local model download required. Works with OpenAI, OpenRouter, Gemini, Claude, Groq, DeepSeek, or any custom OpenAI-compatible URL.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
            <KeyRound className="h-3.5 w-3.5" />
            {keyStorageMode === 'session' ? 'Memory-Only Keys' : 'Encrypted Vault'}
          </span>
        </div>

        <form onSubmit={handleSave} className="mt-5 space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Provider Preset</label>
              <select className="input-field" value={presetId} onChange={(e) => handlePresetChange(e.target.value)}>
                {PROVIDER_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-500">{preset.notes}</p>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Profile Label</label>
              <input className="input-field" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="My Fast Model" />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Base URL</label>
              <input className="input-field font-mono text-xs" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" required />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Model ID</label>
              <input className="input-field font-mono text-xs" value={modelId} onChange={(e) => setModelId(e.target.value)} placeholder="gpt-4o-mini" required />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="md:col-span-1">
              <label className="mb-1.5 block text-xs font-medium text-slate-300">API Key</label>
              <input className="input-field font-mono text-xs" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk-..." autoComplete="off" />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Auth Header</label>
              <input className="input-field font-mono text-xs" value={authHeader} onChange={(e) => setAuthHeader(e.target.value)} />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Auth Prefix</label>
              <input className="input-field font-mono text-xs" value={authPrefix} onChange={(e) => setAuthPrefix(e.target.value)} placeholder="Bearer " />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Routing Mode</label>
              <select className="input-field" value={routingMode} onChange={(e) => setRoutingMode(e.target.value as RoutingMode)}>
                <option value="auto">Auto (Direct, fallback to Relay on CORS)</option>
                <option value="direct">Direct Browser HTTPS</option>
                <option value="relay">Stateless CORS Relay</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Relay Endpoint</label>
              <input className="input-field font-mono text-xs" value={relayUrl} onChange={(e) => setRelayUrl(e.target.value)} />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Key Storage</label>
              <select
                className="input-field"
                value={keyStorageMode}
                onChange={(e) => void updatePreferences({ keyStorageMode: e.target.value as 'session' | 'vault' })}
              >
                <option value="session">Session-Only (Memory Only)</option>
                <option value="vault">Encrypted IndexedDB Vault (AES-GCM)</option>
              </select>
            </div>
          </div>

          {keyStorageMode === 'vault' && (
            <div className="max-w-sm">
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Vault Encryption Passphrase</label>
              <input
                className="input-field"
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Min 4 chars (never leaves device)"
                autoComplete="off"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button type="submit" className="btn-primary">
              <PlugZap className="h-4 w-4" />
              Save API Profile
            </button>
          </div>
        </form>

        {statusMsg && (
          <div
            className={`mt-4 flex items-start gap-2 rounded-xl border p-3 text-sm ${
              statusMsg.kind === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
            }`}
          >
            {statusMsg.kind === 'ok' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
            <span>{statusMsg.text}</span>
          </div>
        )}
      </section>

      <section className="card p-5 md:p-6">
        <h3 className="text-base font-semibold text-white">Saved API Profiles ({apiProfiles.length})</h3>
        {apiProfiles.length === 0 ? (
          <p className="mt-2 text-sm text-slate-400">No API profiles saved yet. Add one above to test connectivity and auto-detect capabilities.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {apiProfiles.map((p) => {
              const isActive = p.id === activeApiProfileId;
              const hasLiveKey = Boolean(sessionKeys[p.id]);
              return (
                <div
                  key={p.id}
                  className={`rounded-xl border p-4 transition ${
                    isActive ? 'border-indigo-500/60 bg-indigo-500/5' : 'border-slate-800 bg-slate-950/60'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-white">{p.label}</span>
                        <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300">{p.modelId}</span>
                        {isActive && <span className="rounded-md bg-indigo-600/30 px-2 py-0.5 text-xs font-medium text-indigo-300">Active</span>}
                        {hasLiveKey ? (
                          <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-300">Key Ready</span>
                        ) : (
                          <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-xs text-amber-300">Key Locked</span>
                        )}
                      </div>
                      <p className="mt-1 truncate font-mono text-xs text-slate-500">{p.baseUrl}</p>
                      {p.capabilities && (
                        <p className="mt-1.5 text-xs text-slate-300">
                          Tier <strong>{p.capabilities.jsonTier}</strong> · {p.capabilities.latencyMs}ms ·{' '}
                          {p.capabilities.emitsThinkingTags ? 'Strips <think> tags · ' : ''}
                          {p.capabilities.reachable ? 'Verified' : 'Fallback'}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {!isActive && (
                        <button className="btn-secondary text-xs" onClick={() => void setActiveApiProfile(p.id)}>
                          Set Active
                        </button>
                      )}
                      <button
                        className="btn-primary text-xs"
                        disabled={testingId === p.id}
                        onClick={() => void handleProbe(p)}
                      >
                        {testingId === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}
                        Test Connection
                      </button>
                      <button className="btn-secondary text-xs text-rose-300 hover:border-rose-500/50" onClick={() => void deleteApiProfile(p.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {!hasLiveKey && keyStorageMode === 'vault' && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
                      <Lock className="h-3.5 w-3.5 text-slate-400" />
                      <input
                        className="input-field max-w-xs py-1.5 text-xs"
                        type="password"
                        placeholder="Vault passphrase to unlock"
                        value={unlockPass}
                        onChange={(e) => setUnlockPass(e.target.value)}
                      />
                      <button className="btn-secondary py-1.5 text-xs" onClick={() => void handleUnlock(p.id)}>
                        Unlock Key
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
