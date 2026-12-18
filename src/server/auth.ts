import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const AUTH_FILE = path.join(DATA_DIR, '.auth.json');
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

interface StoredAuthRecord {
  salt: string;
  hash: string;
  createdAt: string;
}

const runtimeSessionSecret =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

async function readStoredAuth(): Promise<StoredAuthRecord | null> {
  try {
    const raw = await fs.readFile(AUTH_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as StoredAuthRecord;
    if (parsed && typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function scryptAsync(passcode: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(passcode, salt, 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function getAuthStatus(): Promise<{ configured: boolean; envManaged: boolean }> {
  const envPasscode = getEnvPasscode();
  if (envPasscode.length > 0) {
    return { configured: true, envManaged: true };
  }
  const stored = await readStoredAuth();
  return { configured: Boolean(stored), envManaged: false };
}

export async function setupInitialPasscode(passcode: string): Promise<void> {
  const envPasscode = getEnvPasscode();
  if (envPasscode.length > 0) {
    throw new AuthError('Autenticação já gerenciada pela variável ADMIN_PASSCODE.', 409);
  }
  const existing = await readStoredAuth();
  if (existing) {
    throw new AuthError('A senha de administrador já foi configurada anteriormente.', 409);
  }
  const normalized = passcode.trim();
  if (normalized.length < 6) {
    throw new AuthError('A senha inicial deve ter pelo menos 6 caracteres.', 400);
  }

  await fs.mkdir(DATA_DIR, { recursive: true });
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(normalized, salt);
  const record: StoredAuthRecord = {
    salt,
    hash: derived.toString('hex'),
    createdAt: new Date().toISOString(),
  };
  await fs.writeFile(AUTH_FILE, JSON.stringify(record, null, 2), { mode: 0o600, flag: 'wx' });
}

export async function verifyPasscode(passcode: string): Promise<boolean> {
  const candidate = passcode.trim();
  if (!candidate) return false;

  const envPasscode = getEnvPasscode();
  if (envPasscode.length > 0) {
    return timingSafeStringEqual(candidate, envPasscode);
  }

  const stored = await readStoredAuth();
  if (!stored) return false;

  const derived = await scryptAsync(candidate, stored.salt);
  const expected = Buffer.from(stored.hash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function issueSessionToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payloadObj = {
    sub: 'admin',
    exp: expiresAt,
    nonce: crypto.randomBytes(12).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', runtimeSessionSecret)
    .update(payloadB64)
    .digest('base64url');
  return {
    token: `${payloadB64}.${sig}`,
    expiresAt,
  };
}

export function verifySessionToken(token: string): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return false;

  const expectedSig = crypto
    .createHmac('sha256', runtimeSessionSecret)
    .update(payloadB64)
    .digest('base64url');
  if (!timingSafeStringEqual(providedSig, expectedSig)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
      sub?: string;
      exp?: number;
    };
    if (parsed.sub !== 'admin' || typeof parsed.exp !== 'number') return false;
    return parsed.exp > Date.now();
  } catch {
    return false;
  }
}

export async function isTokenAuthorized(token: string): Promise<boolean> {
  if (!token) return false;
  if (verifySessionToken(token)) return true;

  // Also allow headless API clients using ADMIN_PASSCODE directly when configured in env
  const envPasscode = getEnvPasscode();
  if (envPasscode.length > 0 && timingSafeStringEqual(token.trim(), envPasscode)) {
    return true;
  }
  return false;
}

export function extractBearerOrApiKey(req: Request): string {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  const apiKeyHeader = req.headers['x-api-key'];
  if (typeof apiKeyHeader === 'string') {
    return apiKeyHeader.trim();
  }
  return '';
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerOrApiKey(req);
  isTokenAuthorized(token)
    .then((ok) => {
      if (!ok) {
        res.status(401).json({
          error: 'Não autorizado. Informe um token Bearer válido em Authorization ou X-API-Key.',
        });
        return;
      }
      next();
    })
    .catch(() => {
      res.status(401).json({ error: 'Falha na verificação de autenticação.' });
    });
}

export class AuthError extends Error {
  statusCode: number;
  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
  }
}
