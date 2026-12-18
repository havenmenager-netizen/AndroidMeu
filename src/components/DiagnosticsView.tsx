import React from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, XCircle } from 'lucide-react';
import type { CompatibilityReport, DiagnosticSystem } from '../types';

interface DiagnosticsViewProps {
  system: DiagnosticSystem | null;
  compatibility: CompatibilityReport | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

function StatusLabel({ ok, warn, text }: { ok?: boolean; warn?: boolean; text: string }) {
  if (ok) {
    return (
      <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium text-xs">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>{text}</span>
      </span>
    );
  }
  if (warn) {
    return (
      <span className="inline-flex items-center gap-1.5 text-amber-400 font-medium text-xs">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>{text}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-red-400 font-medium text-xs">
      <XCircle className="w-3.5 h-3.5 shrink-0" />
      <span>{text}</span>
    </span>
  );
}

export function DiagnosticsView({
  system,
  compatibility,
  loading,
  error,
  onRefresh,
}: DiagnosticsViewProps) {
  if (loading && !system) {
    return (
      <div className="space-y-4">
        <div className="h-28 bg-[#111827] border border-slate-800 rounded-lg animate-pulse" />
        <div className="h-80 bg-[#111827] border border-slate-800 rounded-lg animate-pulse" />
      </div>
    );
  }

  if (error && !system) {
    return (
      <div className="bg-[#111827] border border-red-900 rounded-lg p-6">
        <p className="text-sm text-red-300 mb-3">{error}</p>
        <button
          onClick={onRefresh}
          className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-sm text-white rounded-lg transition-colors whitespace-nowrap"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  if (!system || !compatibility) return null;

  const redroid = compatibility.compatibility.redroid;
  const fallback = compatibility.compatibility.softwareFallback;

  const rows = [
    {
      item: 'Distribuição Linux',
      detail: `${system.os.distro} (${system.os.distroId})`,
      ok: true,
      statusText: 'Detectado',
    },
    {
      item: 'Kernel Linux',
      detail: `${system.os.kernelRelease}${system.os.isGvisor ? ' · Sandbox gVisor' : ''}${system.os.isLightningAI ? ' · Lightning AI' : ''}`,
      ok: !system.os.isGvisor,
      warn: system.os.kernelMajor < 5 && !system.os.isGvisor,
      statusText: system.os.isGvisor ? 'Restrito (gVisor)' : `v${system.os.kernelMajor}.${system.os.kernelMinor}`,
    },
    {
      item: 'Processador e Arquitetura',
      detail: `${system.cpu.architecture} · ${system.cpu.cores} vCPUs · ${system.cpu.model}`,
      ok: system.cpu.supportedRedroidArch,
      statusText: system.cpu.supportedRedroidArch ? 'Suportada' : 'Incompatível',
    },
    {
      item: 'Memória RAM',
      detail: `${system.memory.availableGb} GB disponíveis de ${system.memory.totalGb} GB totais`,
      ok: system.memory.totalMb >= 3800,
      warn: system.memory.totalMb >= 2048 && system.memory.totalMb < 3800,
      statusText: system.memory.totalMb >= 3800 ? 'Adequada' : system.memory.totalMb >= 2048 ? 'Mínima' : 'Insuficiente',
    },
    {
      item: 'Espaço em Disco',
      detail: `${system.disk.freeGb} GB livres de ${system.disk.totalGb} GB (${system.disk.workspacePath})`,
      ok: system.disk.freeGb >= 15,
      warn: system.disk.freeGb >= 6 && system.disk.freeGb < 15,
      statusText: system.disk.freeGb >= 15 ? 'Adequado' : system.disk.freeGb >= 6 ? 'Moderado' : 'Insuficiente',
    },
    {
      item: 'Virtualização KVM',
      detail: system.kvm.reason,
      ok: system.kvm.usable,
      warn: !system.kvm.usable && !system.os.isGvisor,
      statusText: system.kvm.usable ? 'Disponível (R/W)' : 'Ausente',
    },
    {
      item: 'Binder e Ashmem',
      detail: `binder=${system.androidKernel.devices.binder} · binderfs=${system.androidKernel.binderfsSupported} · ashmem=${system.androidKernel.devices.ashmem} · PSI=${system.androidKernel.psiSupported}`,
      ok: system.androidKernel.binderReady,
      statusText: system.androidKernel.binderReady ? 'Disponível' : 'Indisponível',
    },
    {
      item: 'Módulos Android no Kernel',
      detail: `binder_linux carregado=${system.androidKernel.loadedModules.binder_linux} (disponível=${system.androidKernel.availableModules.binder_linux}) · overlay=${system.androidKernel.loadedModules.overlay}`,
      ok: system.androidKernel.loadedModules.binder_linux || system.androidKernel.binderfsSupported,
      warn: system.androidKernel.availableModules.binder_linux && !system.androidKernel.loadedModules.binder_linux,
      statusText: system.androidKernel.binderReady
        ? 'Pronto'
        : system.androidKernel.availableModules.binder_linux
          ? 'Carregável via modprobe'
          : 'Ausente',
    },
    {
      item: 'Docker e Containers Privilegiados',
      detail: system.privileges.dockerDaemonRunning
        ? `${system.privileges.dockerVersion || 'Docker ativo'} · Compose=${system.privileges.dockerComposeAvailable} · Privilegiado=${system.privileges.privilegedContainersPossible}`
        : system.privileges.dockerError || 'Daemon Docker inacessível',
      ok: system.privileges.dockerDaemonRunning && system.privileges.privilegedContainersPossible,
      statusText: system.privileges.dockerDaemonRunning ? 'Ativo' : 'Indisponível',
    },
    {
      item: 'GPU / Renderização',
      detail: system.gpu.hasHardwareDri
        ? `DRI detectado: ${system.gpu.driNodes.join(', ')}${system.gpu.nvidiaGpu ? ` · ${system.gpu.nvidiaGpu}` : ''}`
        : 'Sem /dev/dri — recomendado androidboot.redroid_gpu_mode=guest',
      ok: system.gpu.hasHardwareDri,
      warn: !system.gpu.hasHardwareDri,
      statusText: system.gpu.hasHardwareDri ? 'Hardware (host)' : 'Software (guest)',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Diagnóstico real do servidor</h2>
          <p className="text-sm text-slate-400">
            Inspeção direta executada via Python no host em{' '}
            <span className="font-mono text-slate-300">{new Date(system.timestamp).toLocaleString('pt-BR')}</span>
          </p>
        </div>
        <button
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-sm font-medium text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>Atualizar diagnóstico</span>
        </button>
      </div>

      {/* Verdict Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#111827] border border-slate-800 rounded-lg p-5">
          <div className="flex items-center justify-between gap-3 mb-2">
            <h3 className="text-sm font-semibold text-white">Compatibilidade com Redroid</h3>
            <StatusLabel
              ok={redroid.status === 'compatible'}
              warn={redroid.status === 'needs_setup'}
              text={
                redroid.status === 'compatible'
                  ? 'Compatível'
                  : redroid.status === 'needs_setup'
                    ? 'Requer preparação'
                    : 'Incompatível'
              }
            />
          </div>
          <p className="text-sm text-slate-300 mb-4">{redroid.summary}</p>

          {redroid.blockers.length > 0 && (
            <div className="space-y-2 mb-3">
              <div className="text-xs font-medium text-red-400">Limitações bloqueantes detectadas</div>
              <ul className="space-y-1.5 text-xs text-red-200">
                {redroid.blockers.map((item, idx) => (
                  <li key={idx} className="bg-red-950/40 border border-red-900/70 rounded px-3 py-2">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {redroid.requiredSetupActions.length > 0 && (
            <div className="space-y-2 mb-3">
              <div className="text-xs font-medium text-amber-400">Ações necessárias antes da execução</div>
              <ul className="space-y-1.5 text-xs text-amber-200">
                {redroid.requiredSetupActions.map((item, idx) => (
                  <li key={idx} className="bg-amber-950/30 border border-amber-900/60 rounded px-3 py-2">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {redroid.warnings.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-400">Observações do ambiente</div>
              <ul className="space-y-1 text-xs text-slate-400">
                {redroid.warnings.map((item, idx) => (
                  <li key={idx}>• {item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="bg-[#111827] border border-slate-800 rounded-lg p-5">
          <div className="flex items-center justify-between gap-3 mb-2">
            <h3 className="text-sm font-semibold text-white">Alternativa por Software (QEMU TCG)</h3>
            <StatusLabel
              warn={fallback.status === 'available_slow'}
              text={fallback.status === 'available_slow' ? 'Executável (lento)' : 'Bloqueada'}
            />
          </div>
          <p className="text-sm text-slate-300 mb-4">{fallback.summary}</p>

          {fallback.blockers.length > 0 ? (
            <div className="space-y-2">
              <div className="text-xs font-medium text-red-400">Impedimentos para emulação por software</div>
              <ul className="space-y-1.5 text-xs text-red-200">
                {fallback.blockers.map((item, idx) => (
                  <li key={idx} className="bg-red-950/40 border border-red-900/70 rounded px-3 py-2">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-xs text-slate-400 leading-relaxed">
              Arquivo de referência disponível em <code className="text-slate-200">docker/docker-compose.software.yml</code>.
              Indicado apenas para aplicativos leves sem aceleração 3D quando KVM e Binder não estão disponíveis.
            </p>
          )}
        </div>
      </div>

      {/* Hardware & Kernel Audit Table */}
      <div className="bg-[#111827] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Inventário de Hardware, Kernel e Permissões</h3>
          <span className="text-xs text-slate-400 font-mono">
            UID {system.privileges.uid} · CapEff {system.privileges.capEff || 'n/d'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400">
                <th className="py-2.5 px-5 font-medium">Recurso</th>
                <th className="py-2.5 px-5 font-medium">Leitura Real do Sistema</th>
                <th className="py-2.5 px-5 font-medium text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-sm">
              {rows.map((row) => (
                <tr key={row.item} className="hover:bg-slate-800/30 transition-colors">
                  <td className="py-3 px-5 font-medium text-slate-200 whitespace-nowrap">{row.item}</td>
                  <td className="py-3 px-5 text-slate-300 font-mono text-xs">{row.detail}</td>
                  <td className="py-3 px-5 text-right whitespace-nowrap">
                    <StatusLabel ok={row.ok} warn={row.warn} text={row.statusText} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
