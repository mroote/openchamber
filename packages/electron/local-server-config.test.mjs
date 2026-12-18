import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';

import { applyLocalServerEnv, isPortFree, lanBlockedWarning, resolveLocalServerConfig } from './local-server-config.mjs';

const vpnAddress = { address: '100.64.0.5', family: 'IPv4', interfaceName: 'tailscale0' };
const resolve = (settings, { blocked = false, localAddresses = [vpnAddress] } = {}) =>
  resolveLocalServerConfig(settings, { isNetworkAccessBlocked: () => blocked, localAddresses });

test('a saved interface address binds there with a loopback companion', () => {
  const config = resolve({ desktopBindHost: '100.64.0.5', desktopUiPassword: 'pw' });
  assert.equal(config.bindHost, '100.64.0.5');
  assert.equal(config.loopbackCompanion, true);
  assert.equal(config.lanActive, true);
  assert.equal(config.lanBlockedReason, null);

  const env = {};
  applyLocalServerEnv(env, config, { distDir: '/dist', registryId: 'r', opencodeCwd: '/home' });
  assert.equal(env.OPENCHAMBER_HOST, '100.64.0.5');
  assert.equal(env.OPENCHAMBER_LOOPBACK_COMPANION, 'true');
  assert.equal(env.OPENCHAMBER_DESKTOP_LAN_ACCESS_ACTIVE, 'true');
});

test('a custom loopback address starts where the app window connects', () => {
  for (const desktopBindHost of ['::1', '127.0.0.2']) {
    const config = resolve({ desktopBindHost });
    assert.equal(config.bindHost, '127.0.0.1', desktopBindHost);
    assert.equal(config.lanBlockedReason, null, desktopBindHost);
  }
});

test('all interfaces needs no companion', () => {
  const config = resolve({ desktopBindHost: '0.0.0.0', desktopUiPassword: 'pw' });
  assert.equal(config.bindHost, '0.0.0.0');
  assert.equal(config.loopbackCompanion, false);
});

test('the legacy LAN flag still means all interfaces when no address was saved', () => {
  assert.equal(resolve({ desktopLanAccessEnabled: true, desktopUiPassword: 'pw' }).bindHost, '0.0.0.0');
  assert.equal(resolve({ desktopLanAccessEnabled: true, desktopBindHost: '127.0.0.1', desktopUiPassword: 'pw' }).bindHost, '127.0.0.1');
});

test('falls back to loopback with a reason the app can show', () => {
  const cases = [
    [{ desktopBindHost: '100.64.0.5' }, {}, 'missing-password'],
    [{ desktopBindHost: '100.64.0.5', desktopUiPassword: 'pw' }, { blocked: true }, 'enterprise-mode'],
    [{ desktopBindHost: '100.64.0.5', desktopUiPassword: 'pw' }, { localAddresses: [] }, 'address-unavailable'],
  ];
  for (const [settings, options, reason] of cases) {
    const config = resolve(settings, options);
    assert.equal(config.bindHost, '127.0.0.1', reason);
    assert.equal(config.loopbackCompanion, false, reason);
    assert.equal(config.lanActive, false, reason);
    assert.equal(config.lanBlockedReason, reason);
    assert.ok(lanBlockedWarning(reason), reason);
  }
});

test('a port taken on 127.0.0.1 is not free for a specific address', { skip: process.platform !== 'linux' && 'needs 127.0.0.2' }, async () => {
  const blocker = net.createServer();
  await new Promise((done) => blocker.listen(0, '127.0.0.1', done));
  try {
    const { port } = blocker.address();
    const onlyTheAddress = net.createServer();
    await new Promise((done) => onlyTheAddress.listen(port, '127.0.0.2', done));
    await new Promise((done) => onlyTheAddress.close(done));
    assert.equal(await isPortFree(port, '127.0.0.2'), false);
  } finally {
    await new Promise((done) => blocker.close(done));
  }
});
