import type { NetworkInterfaceInfo } from 'node:os';
import net from 'node:net';
import { isLoopbackBindHost, isSpecificNetworkBindHost } from './bind-host.js';

export const DESKTOP_LOOPBACK_BIND_HOST = '127.0.0.1';
export const DESKTOP_ALL_INTERFACES_BIND_HOST = '0.0.0.0';

const BLOCKED_REASONS = ['missing-password', 'enterprise-mode', 'address-unavailable'] as const;

export type DesktopBindBlockedReason = (typeof BLOCKED_REASONS)[number];

export const isDesktopBindBlockedReason = (value: string): value is DesktopBindBlockedReason =>
  BLOCKED_REASONS.some((reason) => reason === value);

export interface LocalBindAddress {
  address: string;
  family: 'IPv4' | 'IPv6';
  interfaceName: string;
}

export const normalizeDesktopBindHost = (value: string): string | null => {
  let host = value.trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  return net.isIP(host) !== 0 && !host.includes('%') ? host : null;
};

const isLinkLocalIpv6 = (address: string) => /^fe[89ab]/i.test(address);

export const listLocalBindAddresses = (
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
): LocalBindAddress[] => {
  const result: LocalBindAddress[] = [];
  for (const [interfaceName, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.internal) continue;
      if (entry.family === 'IPv6' && isLinkLocalIpv6(entry.address)) continue;
      result.push({ address: entry.address, family: entry.family, interfaceName });
    }
  }
  return result;
};

export interface DesktopBindInput {
  bindHostSetting: string | undefined;
  legacyLanAccess: boolean;
  hasPassword: boolean;
  networkBlocked: boolean;
  localAddresses: readonly LocalBindAddress[];
}

export interface DesktopBindResolution {
  bindHost: string;
  loopbackCompanion: boolean;
  blockedReason: DesktopBindBlockedReason | null;
}

const LOOPBACK_ONLY: Omit<DesktopBindResolution, 'blockedReason'> = {
  bindHost: DESKTOP_LOOPBACK_BIND_HOST,
  loopbackCompanion: false,
};

const requestedDesktopBindHost = (bindHostSetting: string | undefined, legacyLanAccess: boolean) =>
  normalizeDesktopBindHost(bindHostSetting ?? '')
  ?? (legacyLanAccess ? DESKTOP_ALL_INTERFACES_BIND_HOST : DESKTOP_LOOPBACK_BIND_HOST);

export const resolveDesktopBindHost = (input: DesktopBindInput): DesktopBindResolution => {
  const requested = requestedDesktopBindHost(input.bindHostSetting, input.legacyLanAccess);
  if (isLoopbackBindHost(requested)) return { ...LOOPBACK_ONLY, blockedReason: null };
  if (input.networkBlocked) return { ...LOOPBACK_ONLY, blockedReason: 'enterprise-mode' };
  if (!input.hasPassword) return { ...LOOPBACK_ONLY, blockedReason: 'missing-password' };
  const specific = isSpecificNetworkBindHost(requested);
  if (specific && !input.localAddresses.some((entry) => entry.address === requested)) {
    return { ...LOOPBACK_ONLY, blockedReason: 'address-unavailable' };
  }
  return { bindHost: requested, loopbackCompanion: specific, blockedReason: null };
};
