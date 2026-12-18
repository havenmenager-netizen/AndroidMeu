import React, { useState } from 'react';
import { Lock, ShieldCheck, KeyRound } from 'lucide-react';
import type { AuthStatus } from '../types';

interface AuthGateProps {
  authStatus: AuthStatus;
  onAuthenticated: (token: string) => void;
}

export function AuthGate({ authStatus, onAuthenticated }: AuthGateProps) {
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSetupMode = !authStatus.configured;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isSetupMode) {
      if (passcode.trim().length < 6) {
        setError('A senha inicial precisa ter no mínimo 6 caracteres.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setError('As senhas digitadas não conferem.');
        return;
      }
    } else if (!passcode.trim()) {
      setError('Informe a senha ou token de acesso.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isSetupMode ? '/api/auth/setup' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Falha na autenticação.');
        return;
      }
      onAuthenticated(data.token);
    } catch {
      setError('Não foi possível conectar ao servidor backend.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-[#111827] border border-slate-800 rounded-xl p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-blue-400">
            {isSetupMode ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
          </div>
          <div>
            <h1 className="text-lg font-semibold text-white tracking-tight">
              Android Cloud Automático
            </h1>
            <p className="text-xs text-slate-400">
              {isSetupMode
                ? 'Configuração inicial de acesso'
                : authStatus.envManaged
                  ? 'Autenticação protegida por variável de ambiente'
                  : 'Console de controle protegido'}
            </p>
          </div>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed mb-6">
          {isSetupMode
            ? 'Defina a senha de administração para proteger o painel web, o stream remoto e todos os endpoints da API REST.'
            : 'Digite a senha de administração configurada para acessar o diagnóstico do servidor, controlar o Android e enviar APKs.'}
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="passcode" className="block text-xs font-medium text-slate-300 mb-1.5">
              {isSetupMode ? 'Nova senha de acesso (mín. 6 caracteres)' : 'Senha ou token de acesso'}
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="passcode"
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                placeholder="••••••••"
                className="w-full bg-[#0b1120] border border-slate-700 rounded-lg pl-9 pr-3 py-2.5 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {isSetupMode && (
            <div>
              <label htmlFor="confirmPasscode" className="block text-xs font-medium text-slate-300 mb-1.5">
                Confirmar senha inicial
              </label>
              <input
                id="confirmPasscode"
                type="password"
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                autoComplete="new-password"
                placeholder="••••••••"
                className="w-full bg-[#0b1120] border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
              />
            </div>
          )}

          {error && (
            <div className="text-xs text-red-300 bg-red-950/50 border border-red-900 rounded-lg px-3 py-2.5">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
          >
            {submitting
              ? 'Validando...'
              : isSetupMode
                ? 'Salvar senha e entrar'
                : 'Desbloquear painel'}
          </button>
        </form>

        <p className="mt-5 text-xs text-slate-500 leading-relaxed">
          O token de sessão permanece apenas na memória do navegador. Para uso em scripts e CI, defina{' '}
          <code className="text-slate-300">ADMIN_PASSCODE</code> nos Secrets ou no arquivo <code className="text-slate-300">.env</code>.
        </p>
      </div>
    </div>
  );
}
