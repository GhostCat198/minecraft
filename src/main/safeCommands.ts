import type { ExtensionAction, ExtensionKind, ProfileAction, SafeAction } from './types.js';

const BASE = 'sudo -n /usr/local/bin/minecraftctl';
const ALLOWED_LOG_LINES = new Set([40, 80, 100, 120, 200, 300, 500]);
const SAFE_FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,180}(?:\.jar|\.jar\.disabled)$/;
const SAFE_BACKUP_RE = /^\/home\/iad\/minecraft\/server\/backups\/(plugins|mods)\/[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}\/[A-Za-z0-9][A-Za-z0-9._-]{0,180}(?:\.jar|\.jar\.disabled)$/;
const SAFE_PROFILE_RE = /^[a-z0-9][a-z0-9._-]{1,80}$/;
const SAFE_PROFILE_TYPE_RE = /^(vanilla|paper|fabric|forge|neoforge|purpur|spigot)$/;
const SAFE_VERSION_RE = /^[A-Za-z0-9._+-]{1,80}$/;

export function sanitizeJarFilename(filename: string): string {
  const name = filename.split(/[\\/]/).pop()?.trim() ?? '';
  if (!SAFE_FILENAME_RE.test(name)) {
    throw new Error('Недопустимое имя файла. Разрешены только безопасные .jar имена без путей, пробелов и спецсимволов.');
  }
  return name;
}

export function sanitizeUploadFilename(filename: string): string {
  const name = sanitizeJarFilename(filename);
  if (!name.endsWith('.jar')) {
    throw new Error('Загружать можно только активные .jar файлы. Для отключения используется отдельная команда.');
  }
  return name;
}

export function sanitizeExtensionKind(kind: ExtensionKind): ExtensionKind {
  if (kind !== 'plugin' && kind !== 'mod') throw new Error('Недопустимый тип расширения.');
  return kind;
}

export function makeRenamedJarFilename(filename: string): string {
  const safe = sanitizeUploadFilename(filename);
  const dot = safe.toLowerCase().lastIndexOf('.jar');
  const base = safe.slice(0, dot);
  const ext = safe.slice(dot);
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  return sanitizeUploadFilename(`${base}-${stamp}${ext}`);
}


export function sanitizeProfileId(value: string): string {
  const id = value.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  if (!SAFE_PROFILE_RE.test(id)) throw new Error('Недопустимое имя профиля. Разрешены латиница, цифры, точка, дефис и подчёркивание.');
  return id;
}

export function sanitizeProfileType(value: string): string {
  const type = value.trim().toLowerCase();
  if (!SAFE_PROFILE_TYPE_RE.test(type)) throw new Error('Недопустимый тип профиля.');
  return type;
}

export function sanitizeVersionToken(value: string): string {
  const token = value.trim();
  if (!SAFE_VERSION_RE.test(token)) throw new Error('Недопустимая версия/loader token.');
  return token;
}

function boolArg(value: boolean): 'yes' | 'no' {
  return value ? 'yes' : 'no';
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function sanitizeBackupPath(path: string): string {
  if (!SAFE_BACKUP_RE.test(path)) throw new Error('Недопустимый путь backup для rollback.');
  return path;
}

export function buildSafeCommand(action: SafeAction, arg?: number): string {
  switch (action) {
    case 'diagnostics':
      return `${BASE} diagnostics`;
    case 'status':
      return `${BASE} status`;
    case 'status-full':
      return `${BASE} status-full`;
    case 'status-show':
      return `${BASE} status-show`;
    case 'is-enabled':
      return `${BASE} is-enabled`;
    case 'last-error':
      return `${BASE} last-error`;
    case 'start':
      return `${BASE} start`;
    case 'stop':
      return `${BASE} stop`;
    case 'restart':
      return `${BASE} restart`;
    case 'logs': {
      const lines = typeof arg === 'number' && ALLOWED_LOG_LINES.has(arg) ? arg : 300;
      return `${BASE} logs ${lines}`;
    }
    case 'listen':
      return `${BASE} listen`;
    case 'properties-read':
      return `${BASE} properties-read`;
    case 'properties-write-safe':
      return `${BASE} properties-write-safe`;
    case 'backup':
    case 'backup-quick':
      return `${BASE} backup-quick`;
    case 'backup-full':
      return `${BASE} backup-full`;
    case 'backups-list':
      return `${BASE} backups-list`;
    case 'version':
      return `${BASE} version`;
    case 'core-detect':
      return `${BASE} core-detect`;
    case 'java-version':
      return `${BASE} java-version`;
    default: {
      const exhaustive: never = action;
      throw new Error(`Unsupported action: ${exhaustive}`);
    }
  }
}

export function buildExtensionCommand(action: ExtensionAction, kind: ExtensionKind, filename?: string, backupPath?: string): string {
  const safeKind = sanitizeExtensionKind(kind);
  switch (action) {
    case 'extensions-list':
      return `${BASE} extensions-list ${safeKind}`;
    case 'extension-backup':
    case 'extension-disable':
    case 'extension-enable':
    case 'extension-delete': {
      const safeName = sanitizeJarFilename(filename ?? '');
      return `${BASE} ${action} ${safeKind} ${shellQuote(safeName)}`;
    }
    case 'extension-restore': {
      const safeName = sanitizeJarFilename(filename ?? '');
      const safeBackup = sanitizeBackupPath(backupPath ?? '');
      return `${BASE} extension-restore ${safeKind} ${shellQuote(safeName)} ${shellQuote(safeBackup)}`;
    }
    default: {
      const exhaustive: never = action;
      throw new Error(`Unsupported extension action: ${exhaustive}`);
    }
  }
}


export function buildProfileCommand(action: ProfileAction, args: Record<string, string | boolean | number | undefined> = {}): string {
  switch (action) {
    case 'profiles-detect':
      return `${BASE} profiles-detect`;
    case 'profiles-list':
      return `${BASE} profiles-list`;
    case 'profiles-install-wrapper':
      return `${BASE} profiles-install-wrapper`;
    case 'profile-prepare': {
      const id = sanitizeProfileId(String(args.id ?? ''));
      const type = sanitizeProfileType(String(args.type ?? ''));
      const version = sanitizeVersionToken(String(args.version ?? ''));
      return `${BASE} profile-prepare ${shellQuote(id)} ${shellQuote(type)} ${shellQuote(version)} ${boolArg(Boolean(args.copyWorld))} ${boolArg(Boolean(args.copySettings))} ${boolArg(Boolean(args.copyLists))} ${boolArg(Boolean(args.copyExtensions))} ${boolArg(Boolean(args.acceptEula))}`;
    }
    case 'profile-set-meta': {
      const id = sanitizeProfileId(String(args.id ?? ''));
      const type = sanitizeProfileType(String(args.type ?? ''));
      const version = sanitizeVersionToken(String(args.version ?? ''));
      const loader = args.loader ? sanitizeVersionToken(String(args.loader)) : '-';
      const build = args.build ? sanitizeVersionToken(String(args.build)) : '-';
      return `${BASE} profile-set-meta ${shellQuote(id)} ${shellQuote(type)} ${shellQuote(version)} ${shellQuote(loader)} ${shellQuote(build)}`;
    }
    case 'profile-backup-current':
      return `${BASE} profile-backup-current`;
    case 'profile-preflight': {
      const id = sanitizeProfileId(String(args.id ?? ''));
      return `${BASE} profile-preflight ${shellQuote(id)}`;
    }
    case 'profile-switch': {
      const id = sanitizeProfileId(String(args.id ?? ''));
      return `${BASE} profile-switch ${shellQuote(id)}`;
    }
    case 'profile-rollback':
      return `${BASE} profile-rollback`;
    case 'profile-test': {
      const id = sanitizeProfileId(String(args.id ?? ''));
      return `${BASE} profile-test ${shellQuote(id)}`;
    }
    case 'profile-tail-log': {
      const id = sanitizeProfileId(String(args.id ?? ''));
      return `${BASE} profile-tail-log ${shellQuote(id)}`;
    }
    default: {
      const exhaustive: never = action;
      throw new Error(`Unsupported profile action: ${exhaustive}`);
    }
  }
}

export function isHelperMissing(stderr: string, stdout: string): boolean {
  const text = `${stderr}\n${stdout}`.toLowerCase();
  return text.includes('/usr/local/bin/minecraftctl') && (text.includes('not found') || text.includes('no such file'));
}

export function isSudoNotConfigured(stderr: string, stdout: string): boolean {
  const text = `${stderr}\n${stdout}`.toLowerCase();
  return text.includes('a password is required') || text.includes('sudo: a password') || text.includes('not allowed to execute') || text.includes('user is not in the sudoers');
}

export function explainSshError(error: unknown): Error {
  if (!(error instanceof Error)) return new Error(String(error));
  const text = error.message.toLowerCase();
  if (text.includes('all configured authentication methods failed') || text.includes('authentication failed')) {
    return new Error('Неверный пароль или ключ SSH. Проверьте пользователя, пароль и способ входа.');
  }
  if (text.includes('timed out') || text.includes('timeout') || text.includes('econnrefused') || text.includes('enotfound') || text.includes('ehostunreach')) {
    return new Error('Не удалось подключиться по SSH. Проверьте IP сервера, порт 22, сеть и firewall.');
  }
  return error;
}

export type RconSafeAction =
  | 'rcon-preflight'
  | 'rcon-enable'
  | 'rcon-test'
  | 'rcon-list'
  | 'rcon-say'
  | 'rcon-save-all'
  | 'rcon-whitelist-on'
  | 'rcon-whitelist-off'
  | 'rcon-whitelist-list'
  | 'rcon-whitelist-add'
  | 'rcon-whitelist-remove'
  | 'rcon-whitelist-reload'
  | 'rcon-op'
  | 'rcon-deop'
  | 'rcon-kick'
  | 'rcon-ban'
  | 'rcon-pardon'
  | 'rcon-player-files';

const PLAYER_RE = /^[A-Za-z0-9_]{3,16}$/;
const RCON_MESSAGE_LIMIT = 200;
const RCON_REASON_LIMIT = 120;

export function sanitizePlayerName(value: string): string {
  const player = value.trim();
  if (!PLAYER_RE.test(player)) {
    throw new Error('Имя игрока некорректно. Разрешены A-Z, a-z, 0-9 и _, длина 3–16 символов.');
  }
  return player;
}

export function sanitizeRconMessage(value: string, limit = RCON_MESSAGE_LIMIT): string {
  const text = value.replace(/\r?\n/g, ' ').trim();
  if (!text) throw new Error('Сообщение не должно быть пустым.');
  if (text.length > limit) throw new Error(`Сообщение слишком длинное. Максимум ${limit} символов.`);
  return text;
}

export function sanitizeRconReason(value = ''): string {
  const text = value.replace(/\r?\n/g, ' ').trim();
  if (text.length > RCON_REASON_LIMIT) throw new Error(`Причина слишком длинная. Максимум ${RCON_REASON_LIMIT} символов.`);
  return text;
}

export function buildRconCommand(action: RconSafeAction, args: Record<string, string | undefined> = {}): string {
  switch (action) {
    case 'rcon-preflight':
    case 'rcon-enable':
    case 'rcon-test':
    case 'rcon-list':
    case 'rcon-save-all':
    case 'rcon-whitelist-on':
    case 'rcon-whitelist-off':
    case 'rcon-whitelist-list':
    case 'rcon-whitelist-reload':
    case 'rcon-player-files':
      return `${BASE} ${action}`;
    case 'rcon-say':
      return `${BASE} rcon-say ${shellQuote(sanitizeRconMessage(args.message ?? ''))}`;
    case 'rcon-whitelist-add':
    case 'rcon-whitelist-remove':
    case 'rcon-op':
    case 'rcon-deop':
    case 'rcon-pardon':
      return `${BASE} ${action} ${shellQuote(sanitizePlayerName(args.player ?? ''))}`;
    case 'rcon-kick':
    case 'rcon-ban': {
      const player = sanitizePlayerName(args.player ?? '');
      const reason = sanitizeRconReason(args.reason ?? '');
      return reason ? `${BASE} ${action} ${shellQuote(player)} ${shellQuote(reason)}` : `${BASE} ${action} ${shellQuote(player)}`;
    }
    default: {
      const exhaustive: never = action;
      throw new Error(`Unsupported RCON action: ${exhaustive}`);
    }
  }
}
