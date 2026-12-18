import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  LogOut,
  MonitorSmartphone,
  RefreshCw,
  SlidersHorizontal,
  TerminalSquare,
} from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { DiagnosticsView } from './components/DiagnosticsView';
import { LogsAndApiView } from './components/LogsAndApiView';
import { OptimizationView } from './components/OptimizationView';
import { RemoteScreenView } from './components/RemoteScreenView';
import type { AndroidStatus, AuthStatus, CompatibilityReport, DiagnosticSystem } from './types';

type ActiveTab = 'diagnostics' | 'remote' | 'optimization' | 'logs';

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('diagnostics');

  const [system, setSystem] = useState<DiagnosticSystem | null>(null);
  const [compatibility, setCompatibility] = useState<CompatibilityReport | null>(null);
  const [status, setStatus] = useState<AndroidStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/auth/status')
      .then((r) => r.json())
      .then((data: AuthStatus) => setAuthStatus(data))
      .catch(() => setAuthStatus({ configured: false, envManaged: false }));
  }, []);

  const fetchAllData = useCallback(async (authToken: string) => {
    setLoading(true);
    setError(null);
    try {
      const headers = { Authorization: `Bearer ${authToken}` };
      const [sysRes, compRes, statRes] = await Promise.all([
        fetch('/system', { headers }),
        fetch('/compatibility', { headers }),
        fetch('/status', { headers }),
      ]);

      if (sysRes.status === 401 || compRes.status === 401 || statRes.status === 401) {
        setToken(null);
        return;
      }

      if (!sysRes.ok || !compRes.ok || !statRes.ok) {
        setError('Erro ao carregar dados do servidor.');
        return;
      }

      const [sysJson, compJson, statJson] = await Promise.all([
        sysRes.json(),
        compRes.json(),
        statRes.json(),
      ]);

      setSystem(sysJson);
      setCompatibility(compJson);
      setStatus(statJson);
    } catch {
      setError('Falha de conexão com a API do servidor.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (token) {
      fetchAllData(token);
    }
  }, [token, fetchAllData]);

  if (!authStatus) {
    return (
      <div className="min-h-screen bg-[#0b1120] text-slate-300 flex items-center justify-center text-sm">
        Verificando acesso ao servidor...
      </div>
    );
  }

  if (!token) {
    return (
      <AuthGate
        authStatus={authStatus}
        onAuthenticated={(issuedToken) => {
          setAuthStatus({ ...authStatus, configured: true });
          setToken(issuedToken);
        }}
      />
    );
  }

  const navItems: { id: ActiveTab; label: string; icon: React.ReactNode }[] = [
    { id: 'diagnostics', label: 'Diagnóstico', icon: <Activity className="w-4 h-4 shrink-0" /> },
    { id: 'remote', label: 'Tela Remota', icon: <MonitorSmartphone className="w-4 h-4 shrink-0" /> },
    { id: 'optimization', label: 'Recursos e Dados', icon: <SlidersHorizontal className="w-4 h-4 shrink-0" /> },
    { id: 'logs', label: 'Logs e API', icon: <TerminalSquare className="w-4 h-4 shrink-0" /> },
  ];

  const tabTitles: Record<ActiveTab, string> = {
    diagnostics: 'Diagnóstico e Compatibilidade',
    remote: 'Acesso Remoto e APKs',
    optimization: 'Otimização e Persistência',
    logs: 'Logs e API REST',
  };

  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100 flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="w-full md:w-64 shrink-0 bg-[#0f172a] border-b md:border-b-0 md:border-r border-slate-800 flex flex-col justify-between">
        <div>
          <div className="px-5 py-4 border-b border-slate-800">
            <div className="text-base font-semibold text-white tracking-tight whitespace-nowrap">
              Android Cloud
            </div>
            <div className="text-xs text-slate-400 mt-0.5 truncate">
              {system?.os.isLightningAI ? 'Lightning AI Studio' : system?.os.distroId || 'Linux Host'} ·{' '}
              {status?.state === 'running'
                ? 'Android ativo'
                : status?.state === 'stopped'
                  ? 'Container parado'
                  : 'Host incompatível'}
            </div>
          </div>

          <nav className="p-3 flex md:flex-col gap-1 overflow-x-auto">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-blue-600/15 text-blue-400 border border-blue-500/30'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50 border border-transparent'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden md:block p-4 border-t border-slate-800">
          <button
            onClick={() => setToken(null)}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Bloquear sessão</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="px-6 py-4 border-b border-slate-800 bg-[#0f172a]/70 flex items-center justify-between gap-8">
          <div className="text-sm text-slate-400 truncate">
            <span className="text-slate-500">Console</span>
            <span className="mx-2 text-slate-600">/</span>
            <span className="text-slate-100 font-medium">{tabTitles[activeTab]}</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => fetchAllData(token)}
              disabled={loading}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-xs font-medium text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-6xl w-full mx-auto">
          {activeTab === 'diagnostics' && (
            <DiagnosticsView
              system={system}
              compatibility={compatibility}
              loading={loading}
              error={error}
              onRefresh={() => fetchAllData(token)}
            />
          )}
          {activeTab === 'remote' && (
            <RemoteScreenView
              token={token}
              status={status}
              onRefreshStatus={() => fetchAllData(token)}
            />
          )}
          {activeTab === 'optimization' && (
            <OptimizationView
              token={token}
              status={status}
              onSaved={() => fetchAllData(token)}
            />
          )}
          {activeTab === 'logs' && <LogsAndApiView token={token} />}
        </main>
      </div>
    </div>
  );
}
