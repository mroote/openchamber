import { afterEach, describe, expect, it, test, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import http, { createServer } from 'node:http';
import net from 'node:net';
import os from 'node:os';
import { createServerStartupRuntime } from './server-startup-runtime.js';

describe('passwordless LAN startup warning', () => {
  const listen = (server, bindHost, unauthenticatedLan, { port = 0, process = { env: {} } } = {}) =>
    createServerStartupRuntime({ process, server }).startListeningAndMaybeTunnel({
      port,
      bindHost,
      unauthenticatedLan,
      startupTunnelRequest: null,
      onTunnelReady: null,
    });

  test.each([
    { bindHost: '0.0.0.0', unauthenticatedLan: true, warnings: 1 },
    { bindHost: '0.0.0.0', unauthenticatedLan: false, warnings: 0 },
    { bindHost: '127.0.0.1', unauthenticatedLan: false, warnings: 0 },
  ])('logs $warnings warning(s) on $bindHost with unauthenticatedLan=$unauthenticatedLan', async ({
    bindHost, unauthenticatedLan, warnings,
  }) => {
    const server = createServer();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const send = vi.fn((_message, acknowledge) => acknowledge(null));
    try {
      const { activePort } = await listen(server, bindHost, unauthenticatedLan, {
        process: { connected: true, send, env: {} },
      });
      expect(send).toHaveBeenCalledExactlyOnceWith(
        { type: 'openchamber:ready', port: activePort, unauthenticatedLan },
        expect.any(Function),
      );
      expect(warn).toHaveBeenCalledTimes(warnings);
      if (warnings) {
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('without UI authentication'));
      }
    } finally {
      warn.mockRestore();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('does not warn if the opted-in LAN listener cannot bind', async () => {
    const occupied = createServer();
    const server = createServer();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { activePort } = await listen(occupied, '0.0.0.0', false);
      await expect(listen(server, '0.0.0.0', true, { port: activePort })).rejects.toMatchObject({ code: 'EADDRINUSE' });
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
      await Promise.all([server, occupied].map((listener) => new Promise((resolve) => listener.close(resolve))));
    }
  });
});

/**
 * The desktop app embeds this server and nothing restarts it, so shutting down
 * on a single uncaught exception turned every stray socket error into "the
 * instance is unreachable until restarted". Only a sustained storm shuts down.
 */
describe('uncaught exception policy', () => {
  const setup = () => {
    const fakeProcess = new EventEmitter();
    let shutdowns = 0;
    const runtime = createServerStartupRuntime({
      process: fakeProcess,
      gracefulShutdown: () => { shutdowns += 1; },
      getSignalsAttached: () => true,
      setSignalsAttached: () => {},
      syncToHmrState: () => {},
    });
    runtime.attachProcessHandlers({ attachSignals: false });
    return { fakeProcess, shutdowns: () => shutdowns };
  };

  test('a single uncaught exception keeps the server running', () => {
    const { fakeProcess, shutdowns } = setup();
    fakeProcess.emit('uncaughtException', new Error('setTypeOfService EINVAL'));
    expect(shutdowns()).toBe(0);
  });

  test('a storm of uncaught exceptions still shuts down', () => {
    const { fakeProcess, shutdowns } = setup();
    for (let i = 0; i < 11; i += 1) {
      fakeProcess.emit('uncaughtException', new Error(`stray ${i}`));
    }
    expect(shutdowns()).toBeGreaterThan(0);
  });

  test('an unhandled rejection is logged without shutting down', () => {
    const { fakeProcess, shutdowns } = setup();
    fakeProcess.emit('unhandledRejection', new Error('late failure'), Promise.resolve());
    expect(shutdowns()).toBe(0);
  });
});

const externalAddress = Object.values(os.networkInterfaces())
  .flatMap((entries) => entries ?? [])
  .find((entry) => entry.family === 'IPv4' && !entry.internal)?.address;

const servers = [];
const blockers = [];

const createRuntime = (server, env = { OPENCHAMBER_LOOPBACK_COMPANION: 'true' }) => createServerStartupRuntime({
  process: { env, send: undefined, connected: false, on: () => process },
  crypto: {},
  server,
  normalizeTunnelBootstrapTtlMs: () => null,
  readSettingsFromDiskMigrated: async () => ({}),
  tunnelAuthController: {},
  startTunnelWithNormalizedRequest: async () => ({ publicUrl: null, mode: 'quick' }),
  gracefulShutdown: () => {},
  getSignalsAttached: () => true,
  setSignalsAttached: () => {},
  syncToHmrState: () => {},
  TUNNEL_MODE_QUICK: 'quick',
  TUNNEL_MODE_MANAGED_LOCAL: 'managed-local',
  TUNNEL_MODE_MANAGED_REMOTE: 'managed-remote',
});

const createEchoServer = () => {
  const server = http.createServer((request, response) => {
    response.end(`${request.socket.remoteAddress}`);
  });
  servers.push(server);
  return server;
};

const get = (host, port) => new Promise((resolve, reject) => {
  http.get({ host, port, agent: false }, (response) => {
    let body = '';
    response.on('data', (chunk) => { body += chunk; });
    response.on('end', () => resolve(body));
  }).on('error', reject);
});

const closeServer = (server) => new Promise((resolve) => {
  if (!server.listening) return resolve();
  server.close(() => resolve());
  server.closeAllConnections?.();
});

afterEach(async () => {
  await Promise.all([...servers.splice(0), ...blockers.splice(0)].map(closeServer));
});

describe.skipIf(!externalAddress)('loopback companion listener', () => {
  it('serves the same routes on 127.0.0.1 as on the chosen address', async () => {
    const server = createEchoServer();
    const { activePort } = await createRuntime(server).startListeningAndMaybeTunnel({
      port: 0,
      bindHost: externalAddress,
      unauthenticatedLan: false,
      startupTunnelRequest: null,
      onTunnelReady: null,
    });

    expect(await get('127.0.0.1', activePort)).toMatch(/^(::ffff:)?127\.0\.0\.1$/);
    expect(await get(externalAddress, activePort)).toBeTruthy();
  });

  it('carries WebSocket upgrades on 127.0.0.1', async () => {
    const server = createEchoServer();
    server.on('upgrade', (_request, socket) => {
      socket.end('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    });
    const { activePort } = await createRuntime(server).startListeningAndMaybeTunnel({
      port: 0,
      bindHost: externalAddress,
      unauthenticatedLan: false,
      startupTunnelRequest: null,
      onTunnelReady: null,
    });

    const status = await new Promise((resolve, reject) => {
      http.request({ host: '127.0.0.1', port: activePort, agent: false, headers: { Connection: 'Upgrade', Upgrade: 'websocket' } })
        .on('upgrade', (response, socket) => { socket.destroy(); resolve(response.statusCode); })
        .on('error', reject)
        .end();
    });
    expect(status).toBe(101);
  });

  it('leaves 127.0.0.1 closed without the companion', async () => {
    const server = createEchoServer();
    const { activePort } = await createRuntime(server, {}).startListeningAndMaybeTunnel({
      port: 0,
      bindHost: externalAddress,
      unauthenticatedLan: false,
      startupTunnelRequest: null,
      onTunnelReady: null,
    });

    await expect(get('127.0.0.1', activePort)).rejects.toMatchObject({ code: 'ECONNREFUSED' });
  });

  it('stops listening and fails when 127.0.0.1 on that port is taken', async () => {
    const blocker = net.createServer();
    blockers.push(blocker);
    await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
    const { port } = blocker.address();

    const server = createEchoServer();
    await expect(createRuntime(server).startListeningAndMaybeTunnel({
      port,
      bindHost: externalAddress,
      unauthenticatedLan: false,
      startupTunnelRequest: null,
      onTunnelReady: null,
    })).rejects.toMatchObject({ code: 'EADDRINUSE' });
    expect(server.listening).toBe(false);
  });

  it('stops answering on 127.0.0.1 when the main server closes', async () => {
    const server = createEchoServer();
    const { activePort } = await createRuntime(server).startListeningAndMaybeTunnel({
      port: 0,
      bindHost: externalAddress,
      unauthenticatedLan: false,
      startupTunnelRequest: null,
      onTunnelReady: null,
    });

    await closeServer(server);
    await expect(get('127.0.0.1', activePort)).rejects.toMatchObject({ code: 'ECONNREFUSED' });
  });
});
