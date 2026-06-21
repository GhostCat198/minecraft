import type {
  BackupEntry,
  BackupMode,
  ConnectionDiagnostics,
  DiagnosticItem,
  MinecraftStatus,
  PropertiesSaveRequest,
  PropertiesSaveResult,
  PropertyKind,
  PropertyRow,
  SafeAction,
  ServerRuntimeState
} from './types.js';
import { buildSafeCommand, isHelperMissing, isSudoNotConfigured } from './safeCommands.js';
import { SshClientManager } from './sshClient.js';

const EXPECTED_VERSION = '26.1.2';

type PropertyMeta = {
  key: string;
  editable: boolean;
  kind: PropertyKind;
  description: string;
  min?: number;
  max?: number;
  recommended?: string;
  warning?: string;
};

const SETTINGS_ALLOWLIST: PropertyMeta[] = [
  { key: 'motd', editable: true, kind: 'string', description: 'Название сервера в списке серверов.' },
  { key: 'max-players', editable: true, kind: 'number', min: 1, max: 20, recommended: '5', description: 'Максимальное количество игроков. Для Pentium G4400 рекомендуется около 5.' },
  { key: 'view-distance', editable: true, kind: 'number', min: 3, max: 10, recommended: '6', description: 'Дальность прорисовки чанков. Для текущего CPU рекомендуется 6.' },
  { key: 'simulation-distance', editable: true, kind: 'number', min: 3, max: 8, recommended: '4', description: 'Дальность симуляции чанков. Для текущего CPU рекомендуется 4.' },
  { key: 'online-mode', editable: true, kind: 'boolean', description: 'Проверка лицензии Minecraft. При false требуется отдельное подтверждение.', warning: 'online-mode=false снижает безопасность сервера.' },
  { key: 'white-list', editable: true, kind: 'boolean', description: 'Включение whitelist.' },
  { key: 'enforce-whitelist', editable: true, kind: 'boolean', description: 'Принудительное применение whitelist.' },
  { key: 'enable-status', editable: true, kind: 'boolean', description: 'Ответ сервера в списке серверов.' },
  { key: 'server-port', editable: true, kind: 'readonly-number', min: 1, max: 65535, recommended: '25565', description: 'Порт Minecraft. В v0.1.1 отображается и валидируется, но менять его не рекомендуется.' }
];

const SETTINGS_BY_KEY = new Map(SETTINGS_ALLOWLIST.map((item) => [item.key, item]));

function cleanOutput(value: string): string {
  return value.replace(/\r/g, '').trim();
}

function parseUptime(statusFull: string): string {
  const activeLine = statusFull.split(/\r?\n/).find((line) => line.includes('Active:'));
  if (!activeLine) return 'неизвестно';
  const sinceMatch = activeLine.match(/since\s+(.+?);/i);
  if (sinceMatch?.[1]) return sinceMatch[1].trim();
  return activeLine.trim();
}

function parseProperties(raw: string): Map<string, string> {
  const result = new Map<string, string>();
  raw.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) return;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    result.set(key, value);
  });
  return result;
}

function parseSystemctlShow(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  raw.split(/\r?\n/).forEach((line) => {
    const eq = line.indexOf('=');
    if (eq <= 0) return;
    result[line.slice(0, eq)] = line.slice(eq + 1);
  });
  return result;
}

function deriveRuntimeState(activeState: string, subState: string): ServerRuntimeState {
  if (activeState === 'active' && subState === 'running') return 'online';
  if (activeState === 'failed') return 'failed';
  if (activeState === 'activating' || subState === 'start-pre' || subState === 'start-post') return 'starting';
  if (activeState === 'inactive' || activeState === 'deactivating') return 'offline';
  return 'unknown';
}

function extractVersion(raw: string): string {
  const text = cleanOutput(raw);
  const match = text.match(/Starting minecraft server version\s+(.+)$/im);
  if (match?.[1]) return match[1].trim();
  return text || 'Не удалось определить';
}

function makeVersionWarning(version: string): string {
  if (!version || version === 'Не удалось определить') return '';
  if (version.includes(EXPECTED_VERSION)) return '';
  if (version.includes('26.2')) return `Сервер запущен на 26.2, ожидаемая версия по текущему плану — ${EXPECTED_VERSION}.`;
  return `Версия сервера отличается от ожидаемой по текущему плану: ожидается ${EXPECTED_VERSION}.`;
}

function makeStatusWarning(activeState: string, listenState: MinecraftStatus['listenState']): string {
  if (activeState === 'active' && listenState !== 'listening') {
    return 'Сервис активен, но порт Minecraft не слушается.';
  }
  if (activeState !== 'active' && listenState === 'listening') {
    return 'Порт занят другим процессом или Minecraft запущен вне systemd.';
  }
  return '';
}

function validatePropertyValue(key: string, value: string): string {
  const meta = SETTINGS_BY_KEY.get(key);
  if (!meta) throw new Error(`Недопустимое поле server.properties: ${key}`);

  const trimmed = String(value).replace(/\r?\n/g, ' ').trim();
  if (meta.kind === 'boolean') {
    if (!['true', 'false'].includes(trimmed)) throw new Error(`${key}: допустимо только true/false.`);
    return trimmed;
  }
  if (meta.kind === 'number' || meta.kind === 'readonly-number') {
    if (!/^\d+$/.test(trimmed)) throw new Error(`${key}: требуется число.`);
    const numeric = Number(trimmed);
    if (typeof meta.min === 'number' && numeric < meta.min) throw new Error(`${key}: значение меньше ${meta.min}.`);
    if (typeof meta.max === 'number' && numeric > meta.max) throw new Error(`${key}: значение больше ${meta.max}.`);
    return String(numeric);
  }
  if (trimmed.length > 160) throw new Error(`${key}: слишком длинное значение.`);
  return trimmed;
}

function serializePropertyChanges(values: Record<string, string>): string {
  return Object.entries(values)
    .filter(([key]) => SETTINGS_BY_KEY.has(key))
    .map(([key, value]) => `${key}=${validatePropertyValue(key, value)}`)
    .join('\n') + '\n';
}

function parseDiagnostics(raw: string): ConnectionDiagnostics {
  const items: DiagnosticItem[] = [];
  const labels: Record<string, string> = {
    HOSTNAME: 'Remote hostname',
    USER: 'SSH user',
    PWD: 'Remote pwd',
    MC_DIR: 'Minecraft path',
    SERVICE: 'minecraft.service',
    PROPERTIES: 'server.properties',
    LATEST_LOG: 'logs/latest.log',
    HELPER: 'minecraftctl helper'
  };

  raw.split(/\r?\n/).forEach((line) => {
    const eq = line.indexOf('=');
    if (eq <= 0) return;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    const ok = !/missing|failed|no|not found/i.test(value);
    items.push({ label: labels[key] ?? key, ok, value });
  });

  return {
    checkedAt: new Date().toLocaleString('ru-RU'),
    items,
    raw: cleanOutput(raw)
  };
}

function parseBackups(raw: string): BackupEntry[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [modified = '', size = '0', path = ''] = line.split('\t');
      const sizeBytes = Number(size) || 0;
      const name = path.split('/').pop() ?? path;
      const sizeText = sizeBytes > 1024 * 1024
        ? `${(sizeBytes / 1024 / 1024).toFixed(1)} MB`
        : `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
      return { modified, sizeBytes, sizeText, path, name };
    });
}

export class MinecraftApi {
  constructor(private readonly ssh: SshClientManager) {}

  private async run(action: SafeAction, arg?: number, timeoutMs?: number) {
    const command = buildSafeCommand(action, arg);
    const result = await this.ssh.exec(command, timeoutMs);
    this.ensureCommandOk(action, result.stdout, result.stderr, result.code);
    return result;
  }

  private async runWithInput(action: SafeAction, input: string, timeoutMs?: number) {
    const command = buildSafeCommand(action);
    const result = await this.ssh.execWithInput(command, input, timeoutMs);
    this.ensureCommandOk(action, result.stdout, result.stderr, result.code);
    return result;
  }

  private ensureCommandOk(action: SafeAction, stdout: string, stderr: string, code: number | null): void {
    const safeNonZero = new Set<SafeAction>([
      'status',
      'status-full',
      'status-show',
      'is-enabled',
      'last-error',
      'logs',
      'listen',
      'version',
      'diagnostics'
    ]);

    if (isHelperMissing(stderr, stdout)) {
      throw new Error('Ubuntu helper /usr/local/bin/minecraftctl не найден или устарел. Установите актуальный scripts/install-ubuntu-helper.sh на сервере.');
    }
    if (isSudoNotConfigured(stderr, stdout)) {
      throw new Error('Нет прав на выполнение команды. sudoers для minecraftctl не настроен или helper установлен неверно. Проверьте /etc/sudoers.d/minecraftctl-iad и sudo visudo -c.');
    }
    if (code !== 0 && !safeNonZero.has(action)) {
      throw new Error(cleanOutput(stderr || stdout || `Команда завершилась с кодом ${code}`));
    }
  }

  async diagnose(): Promise<ConnectionDiagnostics> {
    const result = await this.run('diagnostics', undefined, 12000);
    return parseDiagnostics(result.stdout || result.stderr);
  }

  async getStatus(): Promise<MinecraftStatus> {
    const [status, listen, version, logs, statusFull, statusShow, enabled, lastError] = await Promise.all([
      this.run('status', undefined, 12000),
      this.run('listen', undefined, 12000),
      this.run('version', undefined, 12000),
      this.run('logs', 100, 16000),
      this.run('status-full', undefined, 14000),
      this.run('status-show', undefined, 14000),
      this.run('is-enabled', undefined, 12000),
      this.run('last-error', undefined, 12000)
    ]);

    const show = parseSystemctlShow(statusShow.stdout);
    const activeState = cleanOutput(show.ActiveState || status.stdout || status.stderr || 'unknown');
    const subState = cleanOutput(show.SubState || 'unknown');
    const mainPid = cleanOutput(show.MainPID || '0');
    const execMainStatus = cleanOutput(show.ExecMainStatus || 'unknown');
    const nRestarts = cleanOutput(show.NRestarts || '0');
    const listening = listen.stdout.includes(':25565') || listen.stdout.includes('25565');
    const listenState: MinecraftStatus['listenState'] = listening ? 'listening' : 'not-listening';
    const config = this.ssh.getCurrentConfig();
    const detectedVersion = extractVersion(version.stdout);
    const versionWarning = makeVersionWarning(detectedVersion);
    const warning = makeStatusWarning(activeState, listenState);

    return {
      connected: this.ssh.isConnected(),
      runtimeState: deriveRuntimeState(activeState, subState),
      serviceActive: activeState === 'active',
      serviceState: cleanOutput(status.stdout || status.stderr || 'unknown'),
      activeState,
      subState,
      mainPid,
      execMainStatus,
      nRestarts,
      serviceEnabled: cleanOutput(enabled.stdout || enabled.stderr || 'unknown'),
      listenState,
      version: detectedVersion,
      expectedVersion: EXPECTED_VERSION,
      versionWarning,
      warning,
      lastError: cleanOutput(lastError.stdout || lastError.stderr),
      uptime: parseUptime(statusFull.stdout),
      address: `${config?.host ?? '192.168.0.116'}:25565`,
      serviceName: config?.serviceName ?? 'minecraft.service',
      recentLogs: cleanOutput(logs.stdout) || 'Логи пустые или недоступны.',
      statusFull: cleanOutput(statusFull.stdout || statusFull.stderr)
    };
  }

  async control(action: 'start' | 'stop' | 'restart'): Promise<MinecraftStatus> {
    await this.run(action, undefined, 30000);
    await new Promise((resolve) => setTimeout(resolve, 2000));
    return this.getStatus();
  }

  async getLogs(lines = 300): Promise<string> {
    const allowed = [100, 300, 500].includes(lines) ? lines : 300;
    const result = await this.run('logs', allowed, 20000);
    return cleanOutput(result.stdout || result.stderr || 'Логи пустые или недоступны.');
  }

  async getProperties(): Promise<PropertyRow[]> {
    const result = await this.run('properties-read', undefined, 14000);
    const props = parseProperties(result.stdout);
    return SETTINGS_ALLOWLIST.map((item) => ({
      ...item,
      value: props.get(item.key) ?? ''
    }));
  }

  async saveProperties(request: PropertiesSaveRequest): Promise<PropertiesSaveResult> {
    const input = serializePropertyChanges(request.values);
    const result = await this.runWithInput('properties-write-safe', input, 20000);
    const stdout = cleanOutput(result.stdout || result.stderr);
    const backupPath = stdout.split(/\r?\n/).find((line) => line.startsWith('backup='))?.slice('backup='.length) ?? '';
    const changedRaw = stdout.split(/\r?\n/).find((line) => line.startsWith('changed='))?.slice('changed='.length) ?? '';
    const changedKeys = changedRaw ? changedRaw.split(',').filter(Boolean) : [];
    return {
      backupPath,
      changedKeys,
      restartRecommended: changedKeys.length > 0,
      stdout
    };
  }

  async createBackup(mode: BackupMode = 'quick'): Promise<string> {
    const result = await this.run(mode === 'full' ? 'backup-full' : 'backup-quick', undefined, 180000);
    return cleanOutput(result.stdout || result.stderr || 'Бэкап создан, но путь не получен.');
  }

  async listBackups(): Promise<BackupEntry[]> {
    const result = await this.run('backups-list', undefined, 16000);
    return parseBackups(result.stdout || result.stderr);
  }
}
