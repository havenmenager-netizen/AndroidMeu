import assert from 'node:assert/strict';
import test from 'node:test';
import type { AddressInfo } from 'node:net';

process.env.SKIP_VITE = 'true';
process.env.ADMIN_PASSCODE = 'test-passcode-12345';

const { createApp } = await import('../server.ts');

test('REST API exige autenticação e retorna diagnóstico real do host', async () => {
  const { server } = await createApp();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Rotas protegidas devem bloquear acesso sem token (401)
    for (const route of ['/status', '/system', '/compatibility', '/android/logs']) {
      const res = await fetch(`${baseUrl}${route}`);
      assert.equal(res.status, 401, `Rota ${route} deve exigir autenticação`);
    }

    const startUnauth = await fetch(`${baseUrl}/android/start`, { method: 'POST' });
    assert.equal(startUnauth.status, 401);

    // 2. Login com senha incorreta deve falhar
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'wrong-pass' }),
    });
    assert.equal(badLogin.status, 401);

    // 3. Login válido emite token Bearer
    const okLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'test-passcode-12345' }),
    });
    assert.equal(okLogin.status, 200);
    const loginBody = (await okLogin.json()) as { token: string };
    assert.ok(loginBody.token);

    const authHeaders = { Authorization: `Bearer ${loginBody.token}` };

    // 4. GET /system e /compatibility retornam dados reais do kernel/CPU/RAM
    const sysRes = await fetch(`${baseUrl}/system`, { headers: authHeaders });
    assert.equal(sysRes.status, 200);
    const sysData = (await sysRes.json()) as { os: { kernelRelease: string }; cpu: { cores: number } };
    assert.ok(sysData.os.kernelRelease.length > 0);
    assert.ok(sysData.cpu.cores >= 1);

    const compRes = await fetch(`${baseUrl}/compatibility`, { headers: authHeaders });
    assert.equal(compRes.status, 200);
    const compData = (await compRes.json()) as {
      compatibility: { redroid: { status: string; blockers: string[] } };
    };
    assert.ok(['compatible', 'needs_setup', 'incompatible'].includes(compData.compatibility.redroid.status));

    // 5. GET /status retorna estado real e persistência
    const statusRes = await fetch(`${baseUrl}/status`, { headers: authHeaders });
    assert.equal(statusRes.status, 200);
    const statusData = (await statusRes.json()) as {
      state: string;
      persistentStorage: { preservedOnUpdates: boolean };
    };
    assert.equal(statusData.persistentStorage.preservedOnUpdates, true);

    // 6. PUT /api/config valida limites inválidos e aceita limites válidos
    const badCfg = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ramLimit: 'invalid_value' }),
    });
    assert.equal(badCfg.status, 400);

    const okCfg = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ramLimit: '3g', cpuLimit: '2', fps: 30 }),
    });
    assert.equal(okCfg.status, 200);

    // 7. POST /android/start não inventa sucesso se o host for incompatível
    if (compData.compatibility.redroid.status === 'incompatible') {
      const startRes = await fetch(`${baseUrl}/android/start`, {
        method: 'POST',
        headers: authHeaders,
      });
      assert.equal(startRes.status, 422);
    }

    // 8. GET /android/logs retorna logs reais
    const logsRes = await fetch(`${baseUrl}/android/logs`, { headers: authHeaders });
    assert.equal(logsRes.status, 200);
    const logsData = (await logsRes.json()) as { lines: string[] };
    assert.ok(Array.isArray(logsData.lines));
    assert.ok(logsData.lines.length > 0);
  } finally {
    server.close();
  }
});
