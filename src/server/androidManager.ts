import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { runHostDiagnostics, type DiagnosticReport } from './diagnostics.ts';

const execFileAsync = promisify(execFile);

const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const ANDROID_DATA_DIR = path.join(DATA_DIR, 'android-data');
const APK_UPLOAD_DIR = path.join(DATA_DIR, 'apks');
const CONFIG_FILE = path.join(DATA_DIR, 'config', 'runtime.json');
const COMPOSE_FILE = path.resolve(ROOT_DIR, process.env.ANDROID_COMPOSE_FILE || 'docker/docker-compose.yml');

export interface RuntimeConfig {
  containerName: string;
  image: string;
  ramLimit: string;
  cpuLimit: string;
  storageQuota: string;
  resolution: string;
  dpi: number;
  fps: number;
  gpuMode: 'guest' | 'host';
  adbHost: string;
  adbPort: number;
}

const DEFAULT_CONFIG: RuntimeConfig = {
  containerName: process.env.ANDROID_CONTAINER_NAME || 'android-cloud-redroid',
  image: process.env.REDROID_IMAGE || 'redroid/redroid:13.0.0-latest',
  ramLimit: process.env.ANDROID_RAM_LIMIT || '4g',
  cpuLimit: process.env.ANDROID_CPU_LIMIT || '2',
  storageQuota: process.env.ANDROID_STORAGE_QUOTA || '16G',
  resolution: process.env.ANDROID_RESOLUTION || '720x1280',
  dpi: Number(process.env.ANDROID_DPI || 320),
  fps: Number(process.env.ANDROID_FPS || 30),
  gpuMode: process.env.REDROID_GPU_MODE === 'host' ? 'host' : 'guest',
  adbHost: process.env.ANDROID_ADB_HOST || '127.0.0.1',
  adbPort: Number(process.env.ANDROID_ADB_PORT || 5555),
};

const eventLogBuffer: string[] = [];

export function appendManagerLog(message: string): void {
  const entry = `[${new Date().toISOString()}] ${message}`;
  eventLogBuffer.push(entry);
  if (eventLogBuffer.length > 200) {
    eventLogBuffer.shift();
  }
}

export async function ensurePersistentDirs(): Promise<void> {
  await fs.mkdir(ANDROID_DATA_DIR, { recursive: true });
  await fs.mkdir(APK_UPLOAD_DIR, { recursive: true });
  await fs.mkdir(path.dirname(CONFIG_FILE), { recursive: true });
}

export async function getRuntimeConfig(): Promise<RuntimeConfig> {
  await ensurePersistentDirs();
  try {
    const raw = await fs.readFile(CONFIG_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<RuntimeConfig>;
    return { ...DEFAULT_CONFIG, ...parsed };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function validateRuntimeConfigPatch(patch: Partial<RuntimeConfig>): RuntimeConfig {
  const next = { ...DEFAULT_CONFIG };
  if (patch.ramLimit !== undefined) {
    if (!/^\d+[mgMG]$/.test(patch.ramLimit)) {
      throw new ManagerError('ramLimit inválido. Use formato como 2g, 4g ou 2048m.', 400);
    }
    next.ramLimit = patch.ramLimit.toLowerCase();
  }
  if (patch.cpuLimit !== undefined) {
    const num = Number(patch.cpuLimit);
    if (!Number.isFinite(num) || num < 0.5 || num > 64) {
      throw new ManagerError('cpuLimit inválido. Informe entre 0.5 e 64 vCPUs.', 400);
    }
    next.cpuLimit = String(num);
  }
  if (patch.storageQuota !== undefined) {
    if (!/^\d+[MG]$/.test(patch.storageQuota)) {
      throw new ManagerError('storageQuota inválido. Use formato como 8G, 16G ou 32G.', 400);
    }
    next.storageQuota = patch.storageQuota;
  }
  if (patch.resolution !== undefined) {
    if (!/^\d{3,4}x\d{3,4}$/.test(patch.resolution)) {
      throw new ManagerError('Resolução inválida. Use formato LxA, ex: 720x1280.', 400);
    }
    next.resolution = patch.resolution;
  }
  if (patch.dpi !== undefined) {
    const dpi = Number(patch.dpi);
    if (!Number.isInteger(dpi) || dpi < 120 || dpi > 640) {
      throw new ManagerError('DPI inválido. Informe entre 120 e 640.', 400);
    }
    next.dpi = dpi;
  }
  if (patch.fps !== undefined) {
    const fps = Number(patch.fps);
    if (!Number.isInteger(fps) || fps < 5 || fps > 120) {
      throw new ManagerError('FPS inválido. Informe entre 5 e 120.', 400);
    }
    next.fps = fps;
  }
  if (patch.gpuMode !== undefined) {
    if (patch.gpuMode !== 'guest' && patch.gpuMode !== 'host') {
      throw new ManagerError('gpuMode inválido. Use guest ou host.', 400);
    }
    next.gpuMode = patch.gpuMode;
  }
  if (patch.image !== undefined) {
    if (!/^redroid\/redroid:[a-zA-Z0-9._-]+$/.test(patch.image)) {
      throw new ManagerError('Imagem Redroid inválida.', 400);
    }
    next.image = patch.image;
  }
  return next;
}

export async function saveRuntimeConfig(patch: Partial<RuntimeConfig>): Promise<RuntimeConfig> {
  const current = await getRuntimeConfig();
  const validated = validateRuntimeConfigPatch({ ...current, ...patch });
  await ensurePersistentDirs();
  await fs.writeFile(CONFIG_FILE, JSON.stringify(validated, null, 2), 'utf-8');
  appendManagerLog(
    `Configuração de otimização atualizada (RAM=${validated.ramLimit}, CPU=${validated.cpuLimit}, GPU=${validated.gpuMode}, Res=${validated.resolution}).`,
  );
  return validated;
}

async function execSafe(
  bin: string,
  args: string[],
  timeout = 15000,
  extraEnv?: Record<string, string>,
): Promise<{ ok: boolean; stdout: string; stderr: string; code: number }> {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      timeout,
      maxBuffer: 4 * 1024 * 1024,
      env: extraEnv ? { ...process.env, ...extraEnv } : process.env,
    });
    return { ok: true, stdout: stdout.trim(), stderr: stderr.trim(), code: 0 };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; code?: number; message?: string };
    return {
      ok: false,
      stdout: (e.stdout || '').trim(),
      stderr: (e.stderr || e.message || 'Erro desconhecido').trim(),
      code: typeof e.code === 'number' ? e.code : 1,
    };
  }
}

async function getDirSizeBytes(dirPath: string): Promise<number> {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    let total = 0;
    for (const entry of entries) {
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        total += await getDirSizeBytes(full);
      } else if (entry.isFile()) {
        const stat = await fs.stat(full);
        total += stat.size;
      }
    }
    return total;
  } catch {
    return 0;
  }
}

export interface AndroidRuntimeStatus {
  state: 'running' | 'stopped' | 'unavailable';
  containerExists: boolean;
  containerStatusText: string;
  adbConnected: boolean;
  adbTarget: string;
  screenResolution: string | null;
  persistentStorage: {
    path: string;
    bytesUsed: number;
    mbUsed: number;
    preservedOnUpdates: boolean;
  };
  config: RuntimeConfig;
  compatibilitySummary: DiagnosticReport['compatibility']['redroid'];
}

export async function getAndroidStatus(): Promise<AndroidRuntimeStatus> {
  await ensurePersistentDirs();
  const [diag, config, storageBytes] = await Promise.all([
    runHostDiagnostics(),
    getRuntimeConfig(),
    getDirSizeBytes(ANDROID_DATA_DIR),
  ]);

  const adbTarget = `${config.adbHost}:${config.adbPort}`;
  let state: AndroidRuntimeStatus['state'] = 'unavailable';
  let containerExists = false;
  let containerStatusText = 'Docker indisponível neste ambiente.';
  let adbConnected = false;
  let screenResolution: string | null = null;

  if (diag.privileges.dockerDaemonRunning) {
    const inspect = await execSafe('docker', [
      'inspect',
      '-f',
      '{{.State.Status}}|{{.State.Running}}',
      config.containerName,
    ]);
    if (inspect.ok && inspect.stdout) {
      containerExists = true;
      const [statusStr, runningStr] = inspect.stdout.split('|');
      state = runningStr === 'true' ? 'running' : 'stopped';
      containerStatusText = `Container ${config.containerName}: ${statusStr}`;
    } else {
      state = 'stopped';
      containerStatusText = `Container ${config.containerName} ainda não foi criado.`;
    }
  } else {
    state = 'unavailable';
    containerStatusText = diag.compatibility.redroid.blockers[0] || 'Docker inacessível no servidor.';
  }

  if (state === 'running' && diag.privileges.adbInstalled) {
    const devicesRes = await execSafe('adb', ['devices'], 5000);
    if (devicesRes.ok && devicesRes.stdout.includes(`${adbTarget}\tdevice`)) {
      adbConnected = true;
      const wmSize = await execSafe('adb', ['-s', adbTarget, 'shell', 'wm', 'size'], 5000);
      if (wmSize.ok) {
        const match = wmSize.stdout.match(/(\d+x\d+)/);
        if (match) screenResolution = match[1];
      }
    }
  }

  return {
    state,
    containerExists,
    containerStatusText,
    adbConnected,
    adbTarget,
    screenResolution,
    persistentStorage: {
      path: ANDROID_DATA_DIR,
      bytesUsed: storageBytes,
      mbUsed: Number((storageBytes / (1024 * 1024)).toFixed(2)),
      preservedOnUpdates: true,
    },
    config,
    compatibilitySummary: diag.compatibility.redroid,
  };
}

function buildComposeEnv(config: RuntimeConfig): Record<string, string> {
  const [width = '720', height = '1280'] = config.resolution.split('x');
  return {
    ANDROID_CONTAINER_NAME: config.containerName,
    REDROID_IMAGE: config.image,
    ANDROID_RAM_LIMIT: config.ramLimit,
    ANDROID_CPU_LIMIT: config.cpuLimit,
    ANDROID_ADB_PORT: String(config.adbPort),
    REDROID_GPU_MODE: config.gpuMode,
    ANDROID_RESOLUTION: config.resolution,
    ANDROID_WIDTH: width,
    ANDROID_HEIGHT: height,
    ANDROID_DPI: String(config.dpi),
    ANDROID_FPS: String(config.fps),
    ANDROID_DATA_DIR,
  };
}

async function assertHostCanRunRedroid(): Promise<DiagnosticReport> {
  const diag = await runHostDiagnostics();
  if (!diag.compatibility.redroid.compatible) {
    throw new ManagerError(
      'Ambiente incompatível para iniciar Redroid.',
      422,
      {
        status: diag.compatibility.redroid.status,
        blockers: diag.compatibility.redroid.blockers,
        requiredSetupActions: diag.compatibility.redroid.requiredSetupActions,
      },
    );
  }
  return diag;
}

export async function startAndroid(): Promise<{ ok: boolean; message: string; status: AndroidRuntimeStatus }> {
  await ensurePersistentDirs();
  await assertHostCanRunRedroid();
  const config = await getRuntimeConfig();

  appendManagerLog(`Iniciando container Redroid (${config.image})...`);
  const res = await execSafe(
    'docker',
    ['compose', '-f', COMPOSE_FILE, 'up', '-d', 'redroid'],
    120000,
    buildComposeEnv(config),
  );
  if (!res.ok) {
    appendManagerLog(`Falha ao iniciar Redroid: ${res.stderr}`);
    throw new ManagerError(`Falha ao iniciar container Redroid: ${res.stderr}`, 500);
  }

  await execSafe('adb', ['connect', `${config.adbHost}:${config.adbPort}`], 10000);
  const status = await getAndroidStatus();
  appendManagerLog(`Container Redroid ativo (ADB conectado=${status.adbConnected}).`);
  return { ok: true, message: 'Ambiente Android iniciado com persistência preservada.', status };
}

export async function stopAndroid(): Promise<{ ok: boolean; message: string; status: AndroidRuntimeStatus }> {
  const diag = await runHostDiagnostics();
  if (!diag.privileges.dockerDaemonRunning) {
    throw new ManagerError('Docker daemon indisponível neste servidor.', 422, {
      blockers: diag.compatibility.redroid.blockers,
    });
  }
  const config = await getRuntimeConfig();
  appendManagerLog(`Parando container ${config.containerName} (dados preservados)...`);
  const res = await execSafe('docker', ['stop', config.containerName], 30000);
  if (!res.ok) {
    throw new ManagerError(`Falha ao parar container: ${res.stderr}`, 500);
  }
  const status = await getAndroidStatus();
  return { ok: true, message: 'Container Android parado. Volumes persistentes preservados.', status };
}

export async function restartAndroid(): Promise<{ ok: boolean; message: string; status: AndroidRuntimeStatus }> {
  await assertHostCanRunRedroid();
  const config = await getRuntimeConfig();
  appendManagerLog(`Reiniciando container ${config.containerName}...`);
  const res = await execSafe('docker', ['restart', config.containerName], 45000);
  if (!res.ok) {
    return startAndroid();
  }
  await execSafe('adb', ['connect', `${config.adbHost}:${config.adbPort}`], 10000);
  const status = await getAndroidStatus();
  return { ok: true, message: 'Container Android reiniciado com sucesso.', status };
}

export async function installApkFile(uploadedPath: string, originalFilename: string): Promise<{ ok: boolean; message: string; output: string }> {
  await ensurePersistentDirs();
  const resolved = path.resolve(uploadedPath);
  if (!resolved.startsWith(APK_UPLOAD_DIR + path.sep)) {
    throw new ManagerError('Caminho de APK fora do diretório permitido.', 400);
  }

  try {
    if (!originalFilename.toLowerCase().endsWith('.apk')) {
      throw new ManagerError('Apenas arquivos .apk são permitidos.', 400);
    }

    const status = await getAndroidStatus();
    if (status.state !== 'running' || !status.adbConnected) {
      throw new ManagerError(
        'Não é possível instalar APK: o container Android não está em execução ou o ADB não está conectado.',
        422,
      );
    }

    appendManagerLog(`Instalando APK "${originalFilename}" via ADB em ${status.adbTarget}...`);
    const res = await execSafe('adb', ['-s', status.adbTarget, 'install', '-r', resolved], 120000);
    if (!res.ok) {
      appendManagerLog(`Erro na instalação do APK "${originalFilename}": ${res.stderr || res.stdout}`);
      throw new ManagerError(`Falha na instalação via ADB: ${res.stderr || res.stdout}`, 500);
    }

    appendManagerLog(`APK "${originalFilename}" instalado com sucesso.`);
    return {
      ok: true,
      message: `APK "${originalFilename}" instalado com sucesso no Android.`,
      output: res.stdout,
    };
  } finally {
    await fs.unlink(resolved).catch(() => {});
  }
}

export async function getAndroidLogs(tailLines = 150): Promise<{ source: string; lines: string[]; containerRunning: boolean }> {
  const safeLines = Math.min(Math.max(Number(tailLines) || 150, 10), 1000);
  const config = await getRuntimeConfig();
  const diag = await runHostDiagnostics();

  if (diag.privileges.dockerDaemonRunning) {
    const logs = await execSafe('docker', ['logs', '--tail', String(safeLines), config.containerName], 10000);
    if (logs.ok) {
      const combined = [logs.stdout, logs.stderr].filter(Boolean).join('\n').split('\n').filter(Boolean);
      return {
        source: `docker:${config.containerName}`,
        lines: combined,
        containerRunning: true,
      };
    }
  }

  return {
    source: 'manager:host-diagnostics',
    lines: [
      `[${diag.timestamp}] Host: ${diag.os.distro} | Kernel: ${diag.os.kernelRelease}`,
      `[${diag.timestamp}] Redroid status: ${diag.compatibility.redroid.status} — ${diag.compatibility.redroid.summary}`,
      ...diag.compatibility.redroid.blockers.map((b) => `[BLOQUEIO] ${b}`),
      ...diag.compatibility.redroid.warnings.map((w) => `[AVISO] ${w}`),
      ...eventLogBuffer,
    ],
    containerRunning: false,
  };
}

export async function captureAdbScreenshot(): Promise<Buffer | null> {
  const config = await getRuntimeConfig();
  const target = `${config.adbHost}:${config.adbPort}`;
  try {
    const result = await new Promise<Buffer | null>((resolve) => {
      execFile(
        'adb',
        ['-s', target, 'exec-out', 'screencap', '-p'],
        { encoding: 'buffer', maxBuffer: 8 * 1024 * 1024, timeout: 4000 },
        (err, stdout) => {
          if (err || !stdout || stdout.length < 100) {
            resolve(null);
            return;
          }
          resolve(stdout);
        },
      );
    });
    return result;
  } catch {
    return null;
  }
}

export type RemoteInputPayload =
  | { type: 'tap'; x: number; y: number }
  | { type: 'swipe'; x1: number; y1: number; x2: number; y2: number; durationMs?: number }
  | { type: 'keyevent'; keycode: number }
  | { type: 'text'; text: string };

export async function sendAdbInput(payload: RemoteInputPayload): Promise<{ ok: boolean; error?: string }> {
  const config = await getRuntimeConfig();
  const target = `${config.adbHost}:${config.adbPort}`;

  if (payload.type === 'tap') {
    const x = Math.round(payload.x);
    const y = Math.round(payload.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > 8192 || y > 8192) {
      return { ok: false, error: 'Coordenadas inválidas.' };
    }
    const res = await execSafe('adb', ['-s', target, 'shell', 'input', 'tap', String(x), String(y)], 3000);
    return { ok: res.ok, error: res.ok ? undefined : res.stderr };
  }

  if (payload.type === 'swipe') {
    const coords = [payload.x1, payload.y1, payload.x2, payload.y2].map((n) => Math.round(n));
    if (coords.some((n) => !Number.isFinite(n) || n < 0 || n > 8192)) {
      return { ok: false, error: 'Coordenadas de swipe inválidas.' };
    }
    const dur = Math.min(Math.max(Math.round(payload.durationMs || 250), 50), 3000);
    const res = await execSafe(
      'adb',
      ['-s', target, 'shell', 'input', 'swipe', ...coords.map(String), String(dur)],
      5000,
    );
    return { ok: res.ok, error: res.ok ? undefined : res.stderr };
  }

  if (payload.type === 'keyevent') {
    const kc = Math.round(payload.keycode);
    if (!Number.isInteger(kc) || kc < 0 || kc > 350) {
      return { ok: false, error: 'Keycode inválido.' };
    }
    const res = await execSafe('adb', ['-s', target, 'shell', 'input', 'keyevent', String(kc)], 3000);
    return { ok: res.ok, error: res.ok ? undefined : res.stderr };
  }

  if (payload.type === 'text') {
    const clean = String(payload.text || '').slice(0, 120);
    if (!/^[\w\s.,@\-:/?!+]+$/.test(clean)) {
      return { ok: false, error: 'Texto contém caracteres não suportados para envio direto.' };
    }
    const escaped = clean.replace(/ /g, '%s');
    const res = await execSafe('adb', ['-s', target, 'shell', 'input', 'text', escaped], 3000);
    return { ok: res.ok, error: res.ok ? undefined : res.stderr };
  }

  return { ok: false, error: 'Tipo de comando desconhecido.' };
}

export function getApkUploadDir(): string {
  return APK_UPLOAD_DIR;
}

export class ManagerError extends Error {
  statusCode: number;
  details?: Record<string, unknown>;
  constructor(message: string, statusCode: number, details?: Record<string, unknown>) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}
