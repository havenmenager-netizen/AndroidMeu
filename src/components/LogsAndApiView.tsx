import React, { useEffect, useState } from 'react';
import { RefreshCw, Terminal } from 'lucide-react';
import type { LogsResponse } from '../types';

interface LogsAndApiViewProps {
  token: string;
}

const API_ENDPOINTS = [
  { method: 'GET', path: '/status', desc: 'Estado do container Android, ADB e volume persistente' },
  { method: 'GET', path: '/system', desc: 'Diagnóstico completo de hardware, kernel, KVM e Binder' },
  { method: 'GET', path: '/compatibility', desc: 'Veredito de compatibilidade para Redroid e software fallback' },
  { method: 'POST', path: '/android/start', desc: 'Inicia container Redroid (bloqueia se o host for incompatível)' },
  { method: 'POST', path: '/android/stop', desc: 'Para o container Android preservando todos os dados' },
  { method: 'POST', path: '/android/restart', desc: 'Reinicia o container Android preservando os dados' },
  { method: 'POST', path: '/android/install-apk', desc: 'Upload multipart (campo apk) e instalação via adb install -r' },
  { method: 'GET', path: '/android/logs', desc: 'Logs do container Docker ou diagnóstico do gerenciador' },
];

export function LogsAndApiView({ token }: LogsAndApiViewProps) {
  const [logs, setLogs] = useState<LogsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [tail, setTail] = useState(150);

  const loadLogs = async (lineCount = tail) => {
    setLoading(true);
    try {
      const res = await fetch(`/android/logs?tail=${lineCount}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setLogs(await res.json());
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs(tail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Logs e Endpoints da API REST</h2>
          <p className="text-sm text-slate-400">
            Fonte atual: <span className="font-mono text-slate-300">{logs?.source || 'carregando...'}</span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={tail}
            onChange={(e) => {
              const next = Number(e.target.value);
              setTail(next);
              loadLogs(next);
            }}
            className="bg-[#111827] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono"
          >
            <option value={50}>50 linhas</option>
            <option value={150}>150 linhas</option>
            <option value={500}>500 linhas</option>
          </select>
          <button
            onClick={() => loadLogs(tail)}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-white rounded-lg transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar logs</span>
          </button>
        </div>
      </div>

      {/* Log Output */}
      <div className="bg-[#080d1a] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-800 flex items-center gap-2 text-xs text-slate-400">
          <Terminal className="w-3.5 h-3.5" />
          <span>Saída de execução real</span>
        </div>
        <pre className="p-4 text-xs text-slate-300 font-mono overflow-x-auto max-h-80 overflow-y-auto leading-relaxed">
          {logs && logs.lines.length > 0 ? logs.lines.join('\n') : 'Nenhum registro retornado.'}
        </pre>
      </div>

      {/* REST API Reference */}
      <div className="bg-[#111827] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">API REST Protegida</h3>
          <span className="text-xs text-slate-400 font-mono">Header obrigatório: Authorization: Bearer &lt;token&gt;</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400">
                <th className="py-2.5 px-5 font-medium">Método</th>
                <th className="py-2.5 px-5 font-medium">Rota</th>
                <th className="py-2.5 px-5 font-medium">Descrição</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {API_ENDPOINTS.map((ep) => (
                <tr key={ep.path} className="hover:bg-slate-800/30">
                  <td className="py-2.5 px-5 font-mono font-semibold text-blue-400 whitespace-nowrap">{ep.method}</td>
                  <td className="py-2.5 px-5 font-mono text-slate-200 whitespace-nowrap">{ep.path}</td>
                  <td className="py-2.5 px-5 text-slate-300">{ep.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
