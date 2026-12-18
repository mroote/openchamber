import { hasDesktopInvoke, invokeDesktop, isDesktopLocalOriginActive } from '@/lib/desktop';

export type DesktopBindAddress = {
  address: string;
  family: 'IPv4' | 'IPv6';
  interfaceName: string;
};

export const listDesktopBindAddresses = async (): Promise<DesktopBindAddress[]> => {
  if (!hasDesktopInvoke() || !isDesktopLocalOriginActive()) {
    return [];
  }

  try {
    const result = await invokeDesktop<DesktopBindAddress[]>('desktop_list_bind_addresses');
    return Array.isArray(result) ? result : [];
  } catch (error) {
    console.warn('Failed to list desktop bind addresses', error);
    return [];
  }
};
