import React, { useEffect, useState } from 'react';
import { HardDrive, Save, ShieldAlert } from 'lucide-react';
import type { AndroidStatus, RuntimeConfig } from '../types';

interface OptimizationViewProps {
  token: string;
  status: AndroidStatus | null;
  onSaved: () => Promise<void>;
}

export function OptimizationView({ token, status, onSaved }: OptimizationViewProps) {
  const [form, setForm] = useState<RuntimeConfig | null>(status?.config || null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (status?.config) {
      setForm(status.config);
    }
  }, [status?.config]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ ok: false, message: data.error || 'Falha ao salvar configuração.' });
      } else {
        setForm(data);
        setFeedback({
          ok: true,
          message: 'Limites de recursos salvos. Reinicie o container Android quando ativo para aplicar.',
        });
        await onSaved();
      }
    } catch {
      setFeedback({ ok: false, message: 'Erro de rede ao salvar configuração.' });
    } finally {
      setSaving(false);
    }
  };

  if (!form) return null;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-white">Otimização de Recursos e Persistência</h2>
        <p className="text-sm text-slate-400">
          Limites aplicados ao Docker Compose e garantia de preservação do volume de dados Android.
        </p>
      </div>

      {/* Persistence Card */}
      <div className="bg-[#111827] border border-slate-800 rounded-lg p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-emerald-400 shrink-0">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">Armazenamento Persistente Android (/data)</h3>
              <p className="text-xs text-slate-400 mt-1">
                Aplicativos instalados, configurações, dados de usuário e progresso de jogos permanecem intactos entre reinicializações e atualizações via <code className="text-slate-300">scripts/update.sh</code>.
              </p>
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-300 font-mono">
                <span>Caminho: {status?.persistentStorage.path}</span>
                <span>Uso atual: {status?.persistentStorage.mbUsed ?? 0} MB</span>
                <span>Quota alvo: {form.storageQuota}</span>
              </div>
            </div>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs text-emerald-400 font-medium">
            <ShieldAlert className="w-4 h-4" />
            <span>Volumes protegidos contra remoção</span>
          </div>
        </div>
      </div>

      {/* Resource Limits Form */}
      <form onSubmit={handleSave} className="bg-[#111827] border border-slate-800 rounded-lg p-6 space-y-5">
        <h3 className="text-sm font-semibold text-white">Limites de CPU, RAM e Vídeo</h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Limite de RAM</label>
            <input
              type="text"
              value={form.ramLimit}
              onChange={(e) => setForm({ ...form, ramLimit: e.target.value })}
              placeholder="4g"
              className="w-full bg-[#0b1120] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Limite de CPUs (vCPU)</label>
            <input
              type="text"
              value={form.cpuLimit}
              onChange={(e) => setForm({ ...form, cpuLimit: e.target.value })}
              placeholder="2"
              className="w-full bg-[#0b1120] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Cota de Armazenamento</label>
            <input
              type="text"
              value={form.storageQuota}
              onChange={(e) => setForm({ ...form, storageQuota: e.target.value })}
              placeholder="16G"
              className="w-full bg-[#0b1120] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Resolução</label>
            <select
              value={form.resolution}
              onChange={(e) => setForm({ ...form, resolution: e.target.value })}
              className="w-full bg-[#0b1120] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
            >
              <option value="540x960">540x960 (Econômico)</option>
              <option value="720x1280">720x1280 (HD Retrato)</option>
              <option value="1280x720">1280x720 (HD Paisagem / Jogos)</option>
              <option value="1080x1920">1080x1920 (Full HD)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">FPS Alvo</label>
            <input
              type="number"
              min={5}
              max={120}
              value={form.fps}
              onChange={(e) => setForm({ ...form, fps: Number(e.target.value) })}
              className="w-full bg-[#0b1120] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Modo de GPU Redroid</label>
            <select
              value={form.gpuMode}
              onChange={(e) => setForm({ ...form, gpuMode: e.target.value as 'guest' | 'host' })}
              className="w-full bg-[#0b1120] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
            >
              <option value="guest">guest (Software CPU — sem /dev/dri)</option>
              <option value="host">host (Aceleração GPU /dev/dri)</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Imagem Redroid</label>
            <select
              value={form.image}
              onChange={(e) => setForm({ ...form, image: e.target.value })}
              className="w-full bg-[#0b1120] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
            >
              <option value="redroid/redroid:13.0.0-latest">redroid/redroid:13.0.0-latest (Android 13)</option>
              <option value="redroid/redroid:12.0.0_64only-latest">redroid/redroid:12.0.0_64only-latest (Android 12 64-bit)</option>
              <option value="redroid/redroid:11.0.0-latest">redroid/redroid:11.0.0-latest (Android 11)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">DPI</label>
            <input
              type="number"
              min={120}
              max={640}
              value={form.dpi}
              onChange={(e) => setForm({ ...form, dpi: Number(e.target.value) })}
              className="w-full bg-[#0b1120] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {feedback && (
          <div
            className={`rounded-lg p-3 text-xs border ${
              feedback.ok
                ? 'bg-emerald-950/40 border-emerald-900 text-emerald-200'
                : 'bg-red-950/40 border-red-900 text-red-200'
            }`}
          >
            {feedback.message}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Salvando...' : 'Salvar configurações'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
