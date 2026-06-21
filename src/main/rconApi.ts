import fs from 'node:fs';
import path from 'node:path';
import type {
  PlayerListResult,
  RconActionHistoryEntry,
  RconActionType,
  RconCommandResult,
  RconEnableResult,
  RconOverview,
  RconPlayerFiles,
  RconPlayerRequest,
  RconPreflight,
  RconPreflightStatus,
  RconSayRequest
} from './types.js';
import { buildRconCommand, type RconSafeAction } from './safeCommands.js';
import { SshClientManager } from './sshClient.js';

function clean(value: string): string {
  return value.replace(/\r/g, '').trim();
}

function keyValue(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  raw.split(/\r?\n/).forEach((line) => {
    const index = line.indexOf('=');
    if (index > 0) out[line.slice(0, index).trim()] = line.slice(index + 1).trim();
  });
  return out;
}

function parseBool(value: string | undefined): boolean {
  return String(value ?? '').toLowerCase() === 'true' || String(value ?? '').toLowerCase() === 'yes';
}

function maskPassword(password: string): string {
  if (!password) return '';
  if (password.length <= 4) return '••••';
  return `${password.slice(0, 2)}${'•'.repeat(Math.min(16, password.length - 4))}${password.slice(-2)}`;
}

function parsePreflight(raw: string): RconPreflight {
  const map = keyValue(raw);
  const serviceActive = parseBool(map.SERVICE_ACTIVE);
  const serverPropertiesFound = parseBool(map.SERVER_PROPERTIES_FOUND);
  const enableRcon = parseBool(map.ENABLE_RCON);
  const port = Number(map.RCON_PORT || '25575') || 25575;
  const passwordSet = parseBool(map.RCON_PASSWORD_SET);
  const localPortListening = parseBool(map.LOCAL_PORT_LISTENING);
  const authOk = parseBool(map.RCON_AUTH_OK);
  let status: RconPreflightStatus = 'unknown';
  let warning = map.WARNING || '';

  if (!serviceActive) status = 'service-offline';
  else if (!serverPropertiesFound) status = 'unknown';
  else if (!enableRcon) status = 'disabled';
  else if (!localPortListening) status = 'restart-required';
  else if (!authOk) status = 'auth-failed';
  else status = 'connected';

  if (!warning) {
    if (status === 'service-offline') warning = 'Minecraft-сервер выключен. Запустите сервер перед RCON-командами.';
    if (status === 'disabled') warning = 'RCON выключен в server.properties.';
    if (status === 'restart-required') warning = 'RCON включён, но сервер ещё не перезапущен или порт 25575 недоступен локально.';
    if (status === 'auth-failed') warning = 'RCON включён, но пароль неверный или авторизация не прошла.';
  }

  return {
    checkedAt: new Date().toLocaleString('ru-RU'),
    status,
    serviceActive,
    serverPropertiesFound,
    enableRcon,
    port,
    passwordSet,
    localPortListening,
    authOk,
    listResult: clean(map.LIST_RESULT || ''),
    warning,
    raw: clean(raw)
  };
}

function parsePlayers(raw: string): PlayerListResult {
  const text = clean(raw);
  const match = text.match(/There are\s+(\d+)\s+of\s+a\s+max\s+of\s+(\d+)\s+players\s+online:?\s*(.*)$/i);
  if (!match) {
    return { online: 0, max: 0, players: [], raw: text, checkedAt: new Date().toLocaleString('ru-RU') };
  }
  const playersRaw = match[3]?.trim() ?? '';
  const players = playersRaw ? playersRaw.split(/,\s*/).map((item) => item.trim()).filter(Boolean) : [];
  return {
    online: Number(match[1]) || players.length,
    max: Number(match[2]) || 0,
    players,
    raw: text,
    checkedAt: new Date().toLocaleString('ru-RU')
  };
}

function parseFiles(raw: string): RconPlayerFiles {
  const map = keyValue(raw);
  return {
    whitelistJson: clean(map.WHITELIST_JSON || '[]'),
    opsJson: clean(map.OPS_JSON || '[]'),
    bannedPlayersJson: clean(map.BANNED_PLAYERS_JSON || '[]'),
    bannedIpsJson: clean(map.BANNED_IPS_JSON || '[]')
  };
}

function previewFor(action: RconActionType, target = '', reason = ''): string {
  switch (action) {
    case 'say': return `say ${target}`;
    case 'save-all': return 'save-all';
    case 'whitelist-on': return 'whitelist on';
    case 'whitelist-off': return 'whitelist off';
    case 'whitelist-list': return 'whitelist list';
    case 'whitelist-add': return `whitelist add ${target}`;
    case 'whitelist-remove': return `whitelist remove ${target}`;
    case 'whitelist-reload': return 'whitelist reload';
    case 'op': return `op ${target}`;
    case 'deop': return `deop ${target}`;
    case 'kick': return reason ? `kick ${target} ${reason}` : `kick ${target}`;
    case 'ban': return reason ? `ban ${target} ${reason}` : `ban ${target}`;
    case 'pardon': return `pardon ${target}`;
    case 'list': return 'list';
    case 'test': return 'list';
    case 'enable-rcon': return 'enable-rcon=true; rcon.port=25575; rcon.password=••••';
    default: return action;
  }
}

export class RconApi {
  private readonly historyPath: string;

  constructor(private readonly ssh: SshClientManager, userDataPath: string) {
    this.historyPath = path.join(userDataPath, 'rcon-action-history.json');
  }

  private readHistory(): RconActionHistoryEntry[] {
    try {
      if (!fs.existsSync(this.historyPath)) return [];
      const parsed = JSON.parse(fs.readFileSync(this.historyPath, 'utf8')) as RconActionHistoryEntry[];
      return Array.isArray(parsed) ? parsed.slice(0, 200) : [];
    } catch {
      return [];
    }
  }

  private writeHistory(items: RconActionHistoryEntry[]): void {
    fs.mkdirSync(path.dirname(this.historyPath), { recursive: true });
    fs.writeFileSync(this.historyPath, JSON.stringify(items.slice(0, 200), null, 2), 'utf8');
  }

  private addHistory(actionType: RconActionType, target: string, commandPreview: string, result: 'success' | 'error', message: string): void {
    const config = this.ssh.getCurrentConfig();
    const entry: RconActionHistoryEntry = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      timestamp: new Date().toLocaleString('ru-RU'),
      serverHost: config?.host ?? 'unknown',
      actionType,
      target,
      result,
      commandPreview,
      message
    };
    this.writeHistory([entry, ...this.readHistory()]);
  }

  private async runHelper(action: RconSafeAction, args: Record<string, string | undefined> = {}, timeoutMs = 18000): Promise<string> {
    const command = buildRconCommand(action, args);
    const result = await this.ssh.exec(command, timeoutMs);
    if (result.code !== 0) throw new Error(clean(result.stderr || result.stdout || `Команда завершилась с кодом ${result.code}`));
    return clean(result.stdout || result.stderr);
  }

  async preflight(): Promise<RconPreflight> {
    const raw = await this.runHelper('rcon-preflight', {}, 20000);
    return parsePreflight(raw);
  }

  async enableRcon(): Promise<RconEnableResult> {
    const raw = await this.runHelper('rcon-enable', {}, 20000);
    const map = keyValue(raw);
    const generatedPassword = map.RCON_PASSWORD || '';
    const result: RconEnableResult = {
      backupPath: map.BACKUP_PATH || '',
      port: Number(map.RCON_PORT || '25575') || 25575,
      generatedPassword,
      passwordMasked: maskPassword(generatedPassword),
      restartRequired: true,
      stdout: raw.replace(generatedPassword, '***')
    };
    this.addHistory('enable-rcon', 'server.properties', 'enable-rcon=true; rcon.port=25575; rcon.password=••••', 'success', `Backup: ${result.backupPath}`);
    return result;
  }

  async overview(): Promise<RconOverview> {
    const preflight = await this.preflight();
    let players: PlayerListResult | null = null;
    if (preflight.status === 'connected') {
      try { players = await this.listPlayers(); } catch { players = null; }
    }
    const files = await this.playerFiles();
    return { preflight, players, files, history: this.readHistory() };
  }

  async listPlayers(): Promise<PlayerListResult> {
    const raw = await this.runHelper('rcon-list', {}, 16000);
    const players = parsePlayers(raw);
    this.addHistory('list', '', 'list', 'success', players.raw);
    return players;
  }

  async playerFiles(): Promise<RconPlayerFiles> {
    const raw = await this.runHelper('rcon-player-files', {}, 12000);
    return parseFiles(raw);
  }

  async sendSay(request: RconSayRequest): Promise<RconCommandResult> {
    return this.command('say', { message: request.message }, request.message);
  }

  async saveAll(): Promise<RconCommandResult> {
    return this.command('save-all');
  }

  async whitelist(action: 'on' | 'off' | 'list' | 'reload' | 'add' | 'remove', player?: string): Promise<RconCommandResult> {
    const map = {
      on: 'whitelist-on', off: 'whitelist-off', list: 'whitelist-list', reload: 'whitelist-reload', add: 'whitelist-add', remove: 'whitelist-remove'
    } as const;
    return this.command(map[action], player ? { player } : {}, player ?? '');
  }

  async playerAction(action: 'op' | 'deop' | 'kick' | 'ban' | 'pardon', request: RconPlayerRequest): Promise<RconCommandResult> {
    return this.command(action, { player: request.player, reason: request.reason }, request.player, request.reason ?? '');
  }

  private async command(action: RconActionType, args: Record<string, string | undefined> = {}, target = '', reason = ''): Promise<RconCommandResult> {
    const commandAction = (`rcon-${action}`) as RconSafeAction;
    const preview = previewFor(action, target, reason);
    try {
      const output = await this.runHelper(commandAction, args, 18000);
      const result: RconCommandResult = { action, preview, output, success: true, timestamp: new Date().toLocaleString('ru-RU') };
      this.addHistory(action, target, preview, 'success', output);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.addHistory(action, target, preview, 'error', message);
      throw error;
    }
  }

  history(): RconActionHistoryEntry[] {
    return this.readHistory();
  }
}
