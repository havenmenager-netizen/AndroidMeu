import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface DiagnosticReport {
  timestamp: string;
  os: {
    distro: string;
    distroId: string;
    distroVersion: string;
    kernelRelease: string;
    kernelVersion: string;
    kernelMajor: number;
    kernelMinor: number;
    isGvisor: boolean;
    isWsl: boolean;
    inContainer: boolean;
    isLightningAI: boolean;
  };
  cpu: {
    architecture: string;
    cores: number;
    model: string;
    virtualizationFlags: {
      vmx: boolean;
      svm: boolean;
      hardwareVirtSupported: boolean;
    };
    supportedRedroidArch: boolean;
  };
  memory: {
    totalMb: number;
    availableMb: number;
    totalGb: number;
    availableGb: number;
    swapTotalMb: number;
  };
  disk: {
    workspacePath: string;
    totalGb: number;
    usedGb: number;
    freeGb: number;
    rootFreeGb: number;
  };
  kvm: {
    devicePresent: boolean;
    readable: boolean;
    writable: boolean;
    usable: boolean;
    cpuFlagsPresent: boolean;
    reason: string;
  };
  androidKernel: {
    devices: Record<string, boolean>;
    binderfsSupported: boolean;
    psiSupported: boolean;
    loadedModules: Record<string, boolean>;
    availableModules: Record<string, boolean>;
    modprobeAvailable: boolean;
    kernelConfigs: Record<string, string | null>;
    binderReady: boolean;
  };
  gpu: {
    driNodes: string[];
    hasHardwareDri: boolean;
    nvidiaGpu: string | null;
    recommendedRedroidGpuMode: 'host' | 'guest';
  };
  privileges: {
    uid: number;
    isRoot: boolean;
    sudoAvailable: boolean;
    passwordlessSudo: boolean;
    capEff: string;
    hasCapSysAdmin: boolean;
    dockerInstalled: boolean;
    dockerVersion: string | null;
    dockerComposeAvailable: boolean;
    dockerSocketExists: boolean;
    dockerDaemonRunning: boolean;
    dockerError: string | null;
    adbInstalled: boolean;
    qemuInstalled: boolean;
    privilegedContainersPossible: boolean;
  };
  compatibility: {
    redroid: {
      status: 'compatible' | 'needs_setup' | 'incompatible';
      compatible: boolean;
      canAutoInstall: boolean;
      summary: string;
      blockers: string[];
      warnings: string[];
      requiredSetupActions: string[];
    };
    softwareFallback: {
      status: 'available_slow' | 'incompatible';
      compatible: boolean;
      summary: string;
      blockers: string[];
    };
  };
}

const SCRIPT_PATH = path.resolve(process.cwd(), 'scripts', 'diagnose.py');

export async function runHostDiagnostics(): Promise<DiagnosticReport> {
  const { stdout } = await execFileAsync(
    'python3',
    [SCRIPT_PATH, '--json', '--workspace', process.cwd()],
    {
      timeout: 15000,
      maxBuffer: 1024 * 1024,
    },
  );
  return JSON.parse(stdout) as DiagnosticReport;
}
