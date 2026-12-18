import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Home,
  LayoutGrid,
  MonitorOff,
  Play,
  Power,
  RotateCw,
  Send,
  Square,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AndroidStatus } from '../types';

interface RemoteScreenViewProps {
  token: string;
  status: AndroidStatus | null;
  onRefreshStatus: () => Promise<void>;
}

export function RemoteScreenView({ token, status, onRefreshStatus }: RemoteScreenViewProps) {
  const [frameSrc, setFrameSrc] = useState<string | null>(null);
  const [streamResolution, setStreamResolution] = useState<string>('720x1280');
  const [wsConnected, setWsConnected] = useState(false);
  const [streamReason, setStreamReason] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    ok: boolean;
    message: string;
    blockers?: string[];
  } | null>(null);

  const [textToSend, setTextToSend] = useState('');
  const [apkFile, setApkFile] = useState<File | null>(null);
  const [apkUploading, setApkUploading] = useState(false);
  const [apkFeedback, setApkFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws/screen`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token }));
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'auth_ok') {
          setWsConnected(true);
        } else if (msg.type === 'frame' && msg.data) {
          setFrameSrc(`data:${msg.mime || 'image/png'};base64,${msg.data}`);
          if (msg.resolution) setStreamResolution(msg.resolution);
          setStreamReason(null);
        } else if (msg.type === 'stream_state') {
          setFrameSrc(null);
          setStreamReason(msg.reason || 'Container Android não está ativo.');
        } else if (msg.type === 'input_error') {
          setActionFeedback({ ok: false, message: msg.error || 'Erro ao enviar comando.' });
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onclose = () => {
      setWsConnected(false);
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [token]);

  const parseDeviceDimensions = (): { w: number; h: number } => {
    const resStr = status?.screenResolution || streamResolution || '720x1280';
    const [wStr, hStr] = resStr.split('x');
    const w = Number(wStr) || 720;
    const h = Number(hStr) || 1280;
    return { w, h };
  };

  const toDeviceCoords = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const el = imgRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const { w, h } = parseDeviceDimensions();
    const x = Math.max(0, Math.min(w, Math.round(((clientX - rect.left) / rect.width) * w)));
    const y = Math.max(0, Math.min(h, Math.round(((clientY - rect.top) / rect.height) * h)));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLImageElement>) => {
    const coords = toDeviceCoords(e.clientX, e.clientY);
    if (coords) {
      dragStartRef.current = coords;
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLImageElement>) => {
    const start = dragStartRef.current;
    dragStartRef.current = null;
    const end = toDeviceCoords(e.clientX, e.clientY);
    if (!start || !end || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;

    const dist = Math.hypot(end.x - start.x, end.y - start.y);
    if (dist > 14) {
      wsRef.current.send(
        JSON.stringify({
          type: 'swipe',
          x1: start.x,
          y1: start.y,
          x2: end.x,
          y2: end.y,
          durationMs: 220,
        }),
      );
    } else {
      wsRef.current.send(JSON.stringify({ type: 'tap', x: end.x, y: end.y }));
    }
  };

  const sendKeyEvent = (keycode: number) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'keyevent', keycode }));
    }
  };

  const handleViewportKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!status?.adbConnected) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      sendKeyEvent(66);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      sendKeyEvent(67);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      sendKeyEvent(4);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      wsRef.current?.send(JSON.stringify({ type: 'text', text: e.key }));
    }
  };

  const handleSendTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textToSend.trim() || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'text', text: textToSend.trim() }));
    setTextToSend('');
  };

  const runLifecycleAction = async (action: 'start' | 'stop' | 'restart') => {
    setActionBusy(action);
    setActionFeedback(null);
    try {
      const res = await fetch(`/android/${action}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setActionFeedback({
          ok: false,
          message: data.error || 'Operação bloqueada.',
          blockers: data.details?.blockers,
        });
      } else {
        setActionFeedback({ ok: true, message: data.message });
      }
      await onRefreshStatus();
    } catch {
      setActionFeedback({ ok: false, message: 'Erro de rede ao comunicar com a API.' });
    } finally {
      setActionBusy(null);
    }
  };

  const handleInstallApk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apkFile) return;
    setApkUploading(true);
    setApkFeedback(null);
    try {
      const formData = new FormData();
      formData.append('apk', apkFile);
      const res = await fetch('/android/install-apk', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setApkFeedback({ ok: false, message: data.error || 'Falha ao instalar APK.' });
      } else {
        setApkFeedback({ ok: true, message: data.message });
        setApkFile(null);
      }
    } catch {
      setApkFeedback({ ok: false, message: 'Erro de rede durante envio do APK.' });
    } finally {
      setApkUploading(false);
    }
  };

  const isRunning = status?.state === 'running' && status.adbConnected;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left/Main Viewport */}
      <div className="lg:col-span-7 bg-[#111827] border border-slate-800 rounded-lg p-5 flex flex-col items-center">
        <div className="w-full flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-white">Tela Android Remota</h2>
            <p className="text-xs text-slate-400 font-mono">
              {status?.screenResolution || status?.config.resolution || '720x1280'} ·{' '}
              {wsConnected ? 'WebSocket conectado' : 'WebSocket desconectado'} ·{' '}
              {isRunning ? 'ADB ativo' : 'Sem sessão ADB'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => sendKeyEvent(4)}
              disabled={!isRunning}
              title="Voltar"
              className="p-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 rounded-lg text-slate-200 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => sendKeyEvent(3)}
              disabled={!isRunning}
              title="Home"
              className="p-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 rounded-lg text-slate-200 transition-colors"
            >
              <Home className="w-4 h-4" />
            </button>
            <button
              onClick={() => sendKeyEvent(187)}
              disabled={!isRunning}
              title="Recentes"
              className="p-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 rounded-lg text-slate-200 transition-colors"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              onClick={() => sendKeyEvent(26)}
              disabled={!isRunning}
              title="Power"
              className="p-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 rounded-lg text-slate-200 transition-colors"
            >
              <Power className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div
          tabIndex={0}
          onKeyDown={handleViewportKeyDown}
          className="w-full max-w-[380px] aspect-[9/16] bg-[#0b1120] border border-slate-800 rounded-xl overflow-hidden flex items-center justify-center focus:outline-none focus:border-blue-500 select-none"
        >
          {frameSrc ? (
            <img
              ref={imgRef}
              src={frameSrc}
              alt="Tela Android ao vivo"
              draggable={false}
              onPointerDown={handlePointerDown}
              onPointerUp={handlePointerUp}
              className="w-full h-full object-contain cursor-crosshair"
            />
          ) : (
            <div className="p-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-xl bg-slate-800/80 border border-slate-700 flex items-center justify-center mx-auto text-slate-400">
                <MonitorOff className="w-6 h-6" />
              </div>
              <div className="text-sm font-medium text-slate-200">
                {status?.state === 'running'
                  ? 'Aguardando primeiro frame ADB...'
                  : 'Ambiente Android não está em execução'}
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {streamReason ||
                  status?.containerStatusText ||
                  'Inicie o container Redroid em um host compatível para transmitir a tela em tempo real.'}
              </p>
            </div>
          )}
        </div>

        <div className="w-full max-w-[380px] mt-4 flex items-center gap-2">
          <button
            onClick={() => sendKeyEvent(24)}
            disabled={!isRunning}
            className="px-3 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 rounded-lg text-xs text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Vol +</span>
          </button>
          <button
            onClick={() => sendKeyEvent(25)}
            disabled={!isRunning}
            className="px-3 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 rounded-lg text-xs text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <VolumeX className="w-3.5 h-3.5" />
            <span>Vol -</span>
          </button>
          <form onSubmit={handleSendTextSubmit} className="flex-1 flex items-center gap-1.5">
            <input
              type="text"
              value={textToSend}
              onChange={(e) => setTextToSend(e.target.value)}
              disabled={!isRunning}
              placeholder="Enviar texto ao Android..."
              className="w-full bg-[#0b1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white placeholder:text-slate-500 disabled:opacity-40 focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={!isRunning || !textToSend.trim()}
              className="p-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-lg transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      </div>

      {/* Right Rail: Lifecycle & APK Install */}
      <div className="lg:col-span-5 space-y-5">
        <div className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-white">Controle do Container Android</h3>
            <p className="text-xs text-slate-400 mt-1">{status?.containerStatusText || 'Verificando estado...'}</p>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <button
              onClick={() => runLifecycleAction('start')}
              disabled={actionBusy !== null}
              className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{actionBusy === 'start' ? 'Iniciando...' : 'Iniciar'}</span>
            </button>
            <button
              onClick={() => runLifecycleAction('restart')}
              disabled={actionBusy !== null}
              className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>{actionBusy === 'restart' ? 'Reiniciando...' : 'Reiniciar'}</span>
            </button>
            <button
              onClick={() => runLifecycleAction('stop')}
              disabled={actionBusy !== null}
              className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-red-300 text-xs font-medium rounded-lg transition-colors whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5" />
              <span>{actionBusy === 'stop' ? 'Parando...' : 'Parar'}</span>
            </button>
          </div>

          {actionFeedback && (
            <div
              className={`rounded-lg p-3 text-xs border ${
                actionFeedback.ok
                  ? 'bg-emerald-950/40 border-emerald-900 text-emerald-200'
                  : 'bg-red-950/40 border-red-900 text-red-200'
              }`}
            >
              <div className="font-medium">{actionFeedback.message}</div>
              {actionFeedback.blockers && actionFeedback.blockers.length > 0 && (
                <ul className="mt-2 space-y-1 text-red-300">
                  {actionFeedback.blockers.map((b, idx) => (
                    <li key={idx}>• {b}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* APK Installer */}
        <div className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-white">Instalar Aplicativo (.apk)</h3>
            <p className="text-xs text-slate-400 mt-1">
              Envia o pacote para o servidor e instala diretamente no Android via <code className="text-slate-300">adb install -r</code>.
            </p>
          </div>

          <form onSubmit={handleInstallApk} className="space-y-3">
            <label className="block border border-dashed border-slate-700 hover:border-slate-500 rounded-lg p-4 text-center cursor-pointer transition-colors">
              <Upload className="w-5 h-5 text-slate-400 mx-auto mb-1.5" />
              <span className="block text-xs text-slate-300">
                {apkFile ? `${apkFile.name} (${(apkFile.size / (1024 * 1024)).toFixed(2)} MB)` : 'Selecionar arquivo .apk (máx. 250 MB)'}
              </span>
              <input
                type="file"
                accept=".apk"
                onChange={(e) => setApkFile(e.target.files?.[0] || null)}
                className="sr-only"
              />
            </label>

            <button
              type="submit"
              disabled={!apkFile || apkUploading}
              className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap"
            >
              {apkUploading ? 'Enviando e instalando via ADB...' : 'Instalar APK no Android'}
            </button>
          </form>

          {apkFeedback && (
            <div
              className={`rounded-lg p-3 text-xs border ${
                apkFeedback.ok
                  ? 'bg-emerald-950/40 border-emerald-900 text-emerald-200'
                  : 'bg-red-950/40 border-red-900 text-red-200'
              }`}
            >
              {apkFeedback.message}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
