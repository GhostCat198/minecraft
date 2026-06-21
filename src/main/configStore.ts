import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { ConnectionConfig } from './types.js';

const DEFAULT_CONFIG: ConnectionConfig = {
  host: '192.168.0.116',
  port: 22,
  username: 'iad',
  minecraftPath: '/home/iad/minecraft/server',
  serviceName: 'minecraft.service'
};

function getConfigPath(): string {
  return path.join(app.getPath('userData'), 'config.json');
}

function normalizeConfig(raw: Partial<ConnectionConfig>): ConnectionConfig {
  return {
    host: typeof raw.host === 'string' && raw.host.trim() ? raw.host.trim() : DEFAULT_CONFIG.host,
    port: Number.isInteger(raw.port) && Number(raw.port) > 0 ? Number(raw.port) : DEFAULT_CONFIG.port,
    username: typeof raw.username === 'string' && raw.username.trim() ? raw.username.trim() : DEFAULT_CONFIG.username,
    minecraftPath: typeof raw.minecraftPath === 'string' && raw.minecraftPath.trim() ? raw.minecraftPath.trim() : DEFAULT_CONFIG.minecraftPath,
    serviceName: typeof raw.serviceName === 'string' && raw.serviceName.trim() ? raw.serviceName.trim() : DEFAULT_CONFIG.serviceName
  };
}

export function readConfig(): ConnectionConfig {
  const configPath = getConfigPath();
  if (!fs.existsSync(configPath)) {
    return DEFAULT_CONFIG;
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Partial<ConnectionConfig>;
    // Passwords are intentionally ignored even if a stale/old file contains one.
    return normalizeConfig(parsed);
  } catch {
    return DEFAULT_CONFIG;
  }
}

export function saveConfig(config: ConnectionConfig): ConnectionConfig {
  const clean = normalizeConfig(config);
  const configPath = getConfigPath();
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(clean, null, 2), 'utf8');
  return clean;
}
