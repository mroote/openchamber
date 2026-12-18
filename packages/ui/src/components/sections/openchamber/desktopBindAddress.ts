export const LOOPBACK_ADDRESS = '127.0.0.1';
export const ALL_INTERFACES_ADDRESS = '0.0.0.0';

const IPV4_PATTERN = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

const isIpv6 = (value: string) => {
  if (!value.includes(':') || value.includes('%')) return false;
  try {
    return new URL(`http://[${value}]/`).hostname !== '';
  } catch {
    return false;
  }
};

export const parseBindAddress = (raw: string): string | null => {
  let value = raw.trim().toLowerCase();
  if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1);
  return IPV4_PATTERN.test(value) || isIpv6(value) ? value : null;
};

export const savedBindAddress = (bindHost: string | undefined, legacyLanAccess: boolean | undefined) =>
  parseBindAddress(bindHost ?? '') ?? (legacyLanAccess === true ? ALL_INTERFACES_ADDRESS : LOOPBACK_ADDRESS);

export const isLoopbackAddress = (address: string) =>
  address === '::1' || address.startsWith('127.');

export const isWildcardAddress = (address: string) =>
  address === ALL_INTERFACES_ADDRESS || address === '::';

export const formatAddressForUrl = (address: string) => (address.includes(':') ? `[${address}]` : address);
