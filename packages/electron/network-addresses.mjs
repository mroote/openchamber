import dgram from 'node:dgram';
import os from 'node:os';

import { listBindAddresses } from './local-server-config.mjs';

const detectLanIPv4Address = async () => {
  const ip = await new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    const finish = (value) => {
      try { socket.close(); } catch {}
      resolve(value);
    };
    socket.once('error', () => finish(null));
    try {
      socket.connect(80, '8.8.8.8', (error) => {
        if (error) return finish(null);
        try {
          const addr = socket.address();
          finish(addr && typeof addr.address === 'string' ? addr.address : null);
        } catch {
          finish(null);
        }
      });
    } catch {
      finish(null);
    }
  });
  if (ip && ip !== '0.0.0.0' && !ip.startsWith('127.')) return ip;

  for (const entries of Object.values(os.networkInterfaces() || {})) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal && entry.address) {
        return entry.address;
      }
    }
  }
  return null;
};

const COMMANDS = {
  desktop_get_lan_address: detectLanIPv4Address,
  desktop_list_bind_addresses: async () => listBindAddresses(),
};

export const networkAddressCommands = {
  handles: (command) => Object.hasOwn(COMMANDS, command),
  invoke: (command) => COMMANDS[command](),
};
