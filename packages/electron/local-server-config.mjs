import net from 'node:net';
import os from 'node:os';
import { z } from 'zod';
import { assignInjectedEnv } from '@openchamber/web/server/lib/injected-env.js';
import { isLoopbackBindHost } from '@openchamber/web/server/lib/security/bind-host.js';
import { listLocalBindAddresses, resolveDesktopBindHost } from '@openchamber/web/server/lib/security/desktop-bind-host.js';

export const DEFAULT_DESKTOP_PORT = 57123;
export const LOOPBACK_BIND_HOST = '127.0.0.1';

const isPortFreeOn = (port, host) => new Promise((resolve) => {
  const test = net.createServer();
  const done = (value) => {
    try { test.close(); } catch {}
    resolve(value);
  };
  test.once('error', () => done(false));
  test.listen(port, host, () => done(true));
});

export const isPortFree = async (port, host = LOOPBACK_BIND_HOST) => {
  if (!Number.isFinite(port) || port <= 0) return false;
  for (const candidate of new Set([host, LOOPBACK_BIND_HOST])) {
    if (!await isPortFreeOn(port, candidate)) return false;
  }
  return true;
};

const pickPortOn = (host) => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.listen(0, host, () => {
    const port = server.address()?.port ?? 0;
    server.close(() => resolve(port));
  });
  server.on('error', reject);
});

export const pickUnusedPort = async (host = LOOPBACK_BIND_HOST) => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const port = await pickPortOn(host);
    if (await isPortFree(port, host)) return port;
  }
  return pickPortOn(host);
};

export const chooseLocalServerPort = async (storedPort, bindHost) => {
  for (const candidate of [storedPort, DEFAULT_DESKTOP_PORT]) {
    if (Number.isFinite(candidate) && candidate > 0 && await isPortFree(candidate, bindHost)) return candidate;
  }
  return pickUnusedPort(bindHost);
};

const localServerSettingsSchema = z.object({
  desktopLanAccessEnabled: z.boolean().optional().catch(undefined),
  desktopBindHost: z.string().optional().catch(undefined),
  desktopUiPassword: z.string().optional().catch(undefined),
  desktopLocalPort: z.number().optional().catch(undefined),
});

export const listBindAddresses = () => listLocalBindAddresses(os.networkInterfaces());

export const resolveLocalServerConfig = (rawSettings, { isNetworkAccessBlocked, localAddresses = listBindAddresses() }) => {
  const settings = localServerSettingsSchema.parse(rawSettings);
  const uiPassword = settings.desktopUiPassword?.trim() ?? '';
  const { bindHost, loopbackCompanion, blockedReason } = resolveDesktopBindHost({
    bindHostSetting: settings.desktopBindHost,
    legacyLanAccess: settings.desktopLanAccessEnabled === true,
    hasPassword: Boolean(uiPassword),
    networkBlocked: isNetworkAccessBlocked(),
    localAddresses,
  });
  return {
    storedPort: Number.isFinite(settings.desktopLocalPort) ? settings.desktopLocalPort : null,
    bindHost,
    loopbackCompanion,
    uiPassword: uiPassword || null,
    lanActive: !isLoopbackBindHost(bindHost),
    lanBlockedReason: blockedReason,
  };
};

const BLOCKED_REASON_WARNINGS = {
  'enterprise-mode': '[desktop] Network access is turned off by enterprise mode; starting on loopback only.',
  'missing-password': '[desktop] A network listening address was requested without a desktop UI password; starting on loopback only.',
  'address-unavailable': '[desktop] The saved listening address is not on any network interface; starting on loopback only.',
};

export const lanBlockedWarning = (reason) => BLOCKED_REASON_WARNINGS[reason] ?? null;

export const applyLocalServerEnv = (env, config, { distDir, registryId, opencodeCwd }) => {
  if (!config.lanBlockedReason) delete env.OPENCHAMBER_DESKTOP_LAN_ACCESS_BLOCKED_REASON;
  if (!config.uiPassword) delete env.OPENCHAMBER_UI_PASSWORD;
  assignInjectedEnv(env, {
    OPENCHAMBER_HOST: config.bindHost,
    OPENCHAMBER_LOOPBACK_COMPANION: config.loopbackCompanion ? 'true' : 'false',
    OPENCHAMBER_DESKTOP_LAN_ACCESS_ACTIVE: config.lanActive ? 'true' : 'false',
    OPENCHAMBER_DESKTOP_LAN_ACCESS_BLOCKED_REASON: config.lanBlockedReason ?? undefined,
    OPENCHAMBER_DIST_DIR: distDir,
    OPENCHAMBER_RUNTIME: 'desktop',
    OPENCHAMBER_DESKTOP_REGISTRY_ID: registryId,
    OPENCHAMBER_OPENCODE_CWD: opencodeCwd,
    OPENCHAMBER_DESKTOP_NOTIFY: 'true',
    OPENCHAMBER_UI_PASSWORD: config.uiPassword ?? undefined,
    OPENCHAMBER_SKIP_API_COMPRESSION: env.OPENCHAMBER_SKIP_API_COMPRESSION || 'true',
    NO_PROXY: env.NO_PROXY || 'localhost,127.0.0.1',
    no_proxy: env.no_proxy || 'localhost,127.0.0.1',
  });
};
