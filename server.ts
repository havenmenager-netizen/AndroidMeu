import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { WebSocketServer, WebSocket } from 'ws';
import {
  AuthError,
  getAuthStatus,
  isTokenAuthorized,
  issueSessionToken,
  requireAuth,
  setupInitialPasscode,
  verifyPasscode,
} from './src/server/auth.ts';
import {
  appendManagerLog,
  captureAdbScreenshot,
  ensurePersistentDirs,
  getAndroidLogs,
  getAndroidStatus,
  getApkUploadDir,
  getRuntimeConfig,
  installApkFile,
  ManagerError,
  restartAndroid,
  saveRuntimeConfig,
  sendAdbInput,
  startAndroid,
  stopAndroid,
  type RemoteInputPayload,
} from './src/server/androidManager.ts';
import { runHostDiagnostics } from './src/server/diagnostics.ts';

dotenv.config();

export async function createApp(): Promise<{ app: express.Express; server: http.Server }> {
  await ensurePersistentDirs();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  const upload = multer({
    dest: getApkUploadDir(),
    limits: {
      fileSize: 250 * 1024 * 1024, // 250 MB APK cap
      files: 1,
    },
    fileFilter: (_req, file, cb) => {
      if (!file.originalname.toLowerCase().endsWith('.apk')) {
        cb(new ManagerError('Apenas arquivos .apk são aceitos.', 400));
        return;
      }
      cb(null, true);
    },
  });

  // Public auth status & login/setup routes
  app.get('/api/auth/status', async (_req, res) => {
    const status = await getAuthStatus();
    res.json(status);
  });

  app.post('/api/auth/setup', async (req, res, next) => {
    try {
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
      await setupInitialPasscode(passcode);
      const session = issueSessionToken();
      appendManagerLog('Senha inicial de administração configurada.');
      res.status(201).json(session);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/login', async (req, res, next) => {
    try {
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
      const valid = await verifyPasscode(passcode);
      if (!valid) {
        res.status(401).json({ error: 'Senha ou token inválido.' });
        return;
      }
      const session = issueSessionToken();
      res.json(session);
    } catch (err) {
      next(err);
    }
  });

  // Protected REST API endpoints (exact required routes + /api aliases)
  const handleStatus = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const status = await getAndroidStatus();
      res.json(status);
    } catch (err) {
      next(err);
    }
  };

  const handleSystem = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const diag = await runHostDiagnostics();
      res.json({
        timestamp: diag.timestamp,
        os: diag.os,
        cpu: diag.cpu,
        memory: diag.memory,
        disk: diag.disk,
        kvm: diag.kvm,
        androidKernel: diag.androidKernel,
        gpu: diag.gpu,
        privileges: diag.privileges,
      });
    } catch (err) {
      next(err);
    }
  };

  const handleCompatibility = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const diag = await runHostDiagnostics();
      res.json({
        timestamp: diag.timestamp,
        compatibility: diag.compatibility,
      });
    } catch (err) {
      next(err);
    }
  };

  const handleStart = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await startAndroid();
      res.json(result);
    } catch (err) {
      next(err);
    }
  };

  const handleStop = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await stopAndroid();
      res.json(result);
    } catch (err) {
      next(err);
    }
  };

  const handleRestart = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await restartAndroid();
      res.json(result);
    } catch (err) {
      next(err);
    }
  };

  const handleInstallApk = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.file) {
        throw new ManagerError('Nenhum arquivo .apk foi enviado no campo "apk".', 400);
      }
      const result = await installApkFile(req.file.path, req.file.originalname);
      res.json(result);
    } catch (err) {
      if (req.file?.path) {
        await fs.unlink(req.file.path).catch(() => {});
      }
      next(err);
    }
  };

  const handleLogs = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const tail = typeof req.query.tail === 'string' ? Number(req.query.tail) : 150;
      const result = await getAndroidLogs(tail);
      res.json(result);
    } catch (err) {
      next(err);
    }
  };

  app.get(['/status', '/api/status'], requireAuth, handleStatus);
  app.get(['/system', '/api/system'], requireAuth, handleSystem);
  app.get(['/compatibility', '/api/compatibility'], requireAuth, handleCompatibility);
  app.post(['/android/start', '/api/android/start'], requireAuth, handleStart);
  app.post(['/android/stop', '/api/android/stop'], requireAuth, handleStop);
  app.post(['/android/restart', '/api/android/restart'], requireAuth, handleRestart);
  app.post(['/android/install-apk', '/api/android/install-apk'], requireAuth, upload.single('apk'), handleInstallApk);
  app.get(['/android/logs', '/api/android/logs'], requireAuth, handleLogs);

  app.get('/api/config', requireAuth, async (_req, res, next) => {
    try {
      res.json(await getRuntimeConfig());
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/config', requireAuth, async (req, res, next) => {
    try {
      const updated = await saveRuntimeConfig(req.body || {});
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // Frontend Vite middleware (dev) or static dist (prod)
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else if (process.env.SKIP_VITE !== 'true') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  // Centralized error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AuthError || err instanceof ManagerError) {
      res.status(err.statusCode).json({
        error: err.message,
        ...(err instanceof ManagerError && err.details ? { details: err.details } : {}),
      });
      return;
    }
    if (err instanceof multer.MulterError) {
      res.status(400).json({ error: `Erro no upload do APK: ${err.message}` });
      return;
    }
    const msg = err instanceof Error ? err.message : 'Erro interno do servidor.';
    res.status(500).json({ error: msg });
  });

  const server = http.createServer(app);

  // Real-time WebSocket bridge for Android screen stream & remote mouse/keyboard events
  const wss = new WebSocketServer({ server, path: '/ws/screen' });
  let streamTimer: NodeJS.Timeout | null = null;
  let isCapturing = false;
  const authenticatedClients = new Set<WebSocket>();

  const stopStreamLoopIfIdle = () => {
    if (authenticatedClients.size === 0 && streamTimer) {
      clearInterval(streamTimer);
      streamTimer = null;
    }
  };

  const startStreamLoopIfNeeded = () => {
    if (streamTimer || authenticatedClients.size === 0) return;
    streamTimer = setInterval(async () => {
      if (isCapturing || authenticatedClients.size === 0) return;
      isCapturing = true;
      try {
        const status = await getAndroidStatus();
        if (status.state !== 'running' || !status.adbConnected) {
          const payload = JSON.stringify({
            type: 'stream_state',
            running: false,
            state: status.state,
            reason: status.containerStatusText,
          });
          for (const client of authenticatedClients) {
            if (client.readyState === WebSocket.OPEN) {
              client.send(payload);
            }
          }
          return;
        }

        const png = await captureAdbScreenshot();
        if (png) {
          const frameMsg = JSON.stringify({
            type: 'frame',
            mime: 'image/png',
            data: png.toString('base64'),
            resolution: status.screenResolution || status.config.resolution,
            timestamp: Date.now(),
          });
          for (const client of authenticatedClients) {
            if (client.readyState === WebSocket.OPEN) {
              client.send(frameMsg);
            }
          }
        }
      } finally {
        isCapturing = false;
      }
    }, 350);
  };

  wss.on('connection', (ws) => {
    let authed = false;
    const authTimeout = setTimeout(() => {
      if (!authed) {
        ws.close(1008, 'Autenticação obrigatória');
      }
    }, 4000);

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString('utf-8')) as
          | { type: 'auth'; token?: string }
          | (RemoteInputPayload & { token?: string });
        if (!authed) {
          if (msg.type === 'auth' && typeof msg.token === 'string' && (await isTokenAuthorized(msg.token))) {
            authed = true;
            clearTimeout(authTimeout);
            authenticatedClients.add(ws);
            ws.send(JSON.stringify({ type: 'auth_ok' }));
            startStreamLoopIfNeeded();
          } else {
            ws.close(1008, 'Token inválido');
          }
          return;
        }

        if (msg.type === 'tap' || msg.type === 'swipe' || msg.type === 'keyevent' || msg.type === 'text') {
          const result = await sendAdbInput(msg as RemoteInputPayload);
          if (!result.ok) {
            ws.send(JSON.stringify({ type: 'input_error', error: result.error }));
          }
        }
      } catch {
        ws.send(JSON.stringify({ type: 'input_error', error: 'Payload WebSocket inválido.' }));
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      authenticatedClients.delete(ws);
      stopStreamLoopIfIdle();
    });
  });

  return { app, server };
}

const isMainEntry =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainEntry) {
  const port = Number(process.env.PORT || 3000);
  createApp()
    .then(({ server }) => {
      server.listen(port, '0.0.0.0', () => {
        console.log(`Android Cloud Automático escutando em http://0.0.0.0:${port}`);
      });
    })
    .catch((err) => {
      console.error('Erro ao iniciar servidor:', err);
      process.exit(1);
    });
}
