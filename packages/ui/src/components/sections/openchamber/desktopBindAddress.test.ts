import { describe, expect, test } from 'bun:test';

import { formatAddressForUrl, isLoopbackAddress, parseBindAddress, savedBindAddress } from './desktopBindAddress';

describe('parseBindAddress', () => {
  test('accepts IPv4 and IPv6 literals in the form the server stores', () => {
    expect(parseBindAddress(' 192.168.1.20 ')).toBe('192.168.1.20');
    expect(parseBindAddress('0.0.0.0')).toBe('0.0.0.0');
    expect(parseBindAddress('[FD7A:115C::1]')).toBe('fd7a:115c::1');
    expect(parseBindAddress('::')).toBe('::');
  });

  test('rejects names, partial or out-of-range addresses and zone ids', () => {
    for (const value of ['', 'localhost', 'my-pc.local', '192.168.1', '256.1.1.1', '1.2.3.4.5', 'fe80::1%eth0', '12345']) {
      expect(parseBindAddress(value)).toBeNull();
    }
  });
});

describe('savedBindAddress', () => {
  test('uses the saved address, and the old switch only before one was saved', () => {
    expect(savedBindAddress('100.64.0.5', true)).toBe('100.64.0.5');
    expect(savedBindAddress(undefined, true)).toBe('0.0.0.0');
    expect(savedBindAddress(undefined, undefined)).toBe('127.0.0.1');
    expect(savedBindAddress('127.0.0.1', true)).toBe('127.0.0.1');
  });
});

describe('address helpers', () => {
  test('tell loopback from network addresses and bracket IPv6 for URLs', () => {
    expect(isLoopbackAddress('127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('::1')).toBe(true);
    expect(isLoopbackAddress('100.64.0.5')).toBe(false);
    expect(formatAddressForUrl('fd00::1')).toBe('[fd00::1]');
    expect(formatAddressForUrl('10.0.0.2')).toBe('10.0.0.2');
  });
});
