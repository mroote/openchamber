import { describe, expect, it } from 'vitest';
import {
  listLocalBindAddresses,
  normalizeDesktopBindHost,
  resolveDesktopBindHost,
} from './desktop-bind-host.js';

const eth0 = { address: '192.168.1.20', family: 'IPv4', interfaceName: 'eth0' };
const tailscale = { address: '100.64.0.5', family: 'IPv4', interfaceName: 'tailscale0' };

const resolve = (overrides = {}) => resolveDesktopBindHost({
  bindHostSetting: undefined,
  legacyLanAccess: false,
  hasPassword: true,
  networkBlocked: false,
  localAddresses: [eth0, tailscale],
  ...overrides,
});

describe('normalizeDesktopBindHost', () => {
  it('accepts IP literals and rejects names, zones and non-strings', () => {
    expect(normalizeDesktopBindHost(' 100.64.0.5 ')).toBe('100.64.0.5');
    expect(normalizeDesktopBindHost('[FD7A::1]')).toBe('fd7a::1');
    expect(normalizeDesktopBindHost('::')).toBe('::');
    for (const value of ['localhost', 'host.example', 'fe80::1%eth0', '300.1.1.1', '']) {
      expect(normalizeDesktopBindHost(value), String(value)).toBeNull();
    }
  });
});

describe('listLocalBindAddresses', () => {
  it('lists external addresses and leaves out loopback and link-local IPv6', () => {
    const entry = (address, family, internal = false) => ({ address, family, internal, netmask: '', mac: '', cidr: null });
    expect(listLocalBindAddresses({
      lo: [entry('127.0.0.1', 'IPv4', true), entry('::1', 'IPv6', true)],
      eth0: [entry('192.168.1.20', 'IPv4'), entry('fe80::abcd', 'IPv6'), entry('fd00::20', 'IPv6')],
    })).toEqual([
      { address: '192.168.1.20', family: 'IPv4', interfaceName: 'eth0' },
      { address: 'fd00::20', family: 'IPv6', interfaceName: 'eth0' },
    ]);
  });
});

describe('resolveDesktopBindHost', () => {
  it('stays on loopback by default', () => {
    expect(resolve()).toEqual({ bindHost: '127.0.0.1', loopbackCompanion: false, blockedReason: null });
  });

  it('serves every loopback choice on 127.0.0.1, where the app window connects', () => {
    for (const bindHostSetting of ['::1', '127.0.0.2']) {
      expect(resolve({ bindHostSetting, hasPassword: false }), bindHostSetting)
        .toEqual({ bindHost: '127.0.0.1', loopbackCompanion: false, blockedReason: null });
    }
  });

  it('reads the old on/off switch only while no address was saved', () => {
    expect(resolve({ legacyLanAccess: true })).toEqual({ bindHost: '0.0.0.0', loopbackCompanion: false, blockedReason: null });
    expect(resolve({ legacyLanAccess: true, bindHostSetting: '127.0.0.1' }).bindHost).toBe('127.0.0.1');
  });

  it('listens on a chosen interface address and asks for a loopback companion', () => {
    expect(resolve({ bindHostSetting: '100.64.0.5' })).toEqual({ bindHost: '100.64.0.5', loopbackCompanion: true, blockedReason: null });
  });

  it('needs no companion for all interfaces', () => {
    expect(resolve({ bindHostSetting: '::' })).toEqual({ bindHost: '::', loopbackCompanion: false, blockedReason: null });
  });

  it('falls back to loopback with the reason when the network is not allowed', () => {
    const loopback = { bindHost: '127.0.0.1', loopbackCompanion: false };
    expect(resolve({ bindHostSetting: '100.64.0.5', networkBlocked: true })).toEqual({ ...loopback, blockedReason: 'enterprise-mode' });
    expect(resolve({ bindHostSetting: '100.64.0.5', hasPassword: false })).toEqual({ ...loopback, blockedReason: 'missing-password' });
    expect(resolve({ bindHostSetting: '0.0.0.0', networkBlocked: true, hasPassword: false })).toEqual({ ...loopback, blockedReason: 'enterprise-mode' });
  });

  it('falls back to loopback when the saved address is on no interface', () => {
    expect(resolve({ bindHostSetting: '100.64.0.9' })).toEqual({
      bindHost: '127.0.0.1',
      loopbackCompanion: false,
      blockedReason: 'address-unavailable',
    });
    expect(resolve({ bindHostSetting: '100.64.0.5', localAddresses: [] }).blockedReason).toBe('address-unavailable');
  });
});
