import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CoreDetection,
  ExtensionAction,
  ExtensionFileActionRequest,
  ExtensionItem,
  ExtensionKind,
  ExtensionOperation,
  ExtensionOperationType,
  ExtensionOverview,
  JarSelection,
  MinecraftServerCore,
  RollbackResult,
  SafeAction,
  UploadConflictMode,
  UploadJarRequest,
  VerificationResult
} from './types.js';
import { buildExtensionCommand, buildSafeCommand, makeRenamedJarFilename, sanitizeExtensionKind, sanitizeJarFilename, sanitizeUploadFilename } from './safeCommands.js';
import { SshClientManager } from './sshClient.js';

const MAX_JAR_BYTES = 250 * 1024 * 1024;
const ERROR_PATTERNS = [
  'ERROR',
  'Exception',
  'Crash',
  'Failed to load',
  'Incompatible',
  'UnsupportedClassVersionError',
  'ModLoadingException',
  'InvalidPluginException',
  'Could not load plugin'
];

function nowRu(): string {
  return new Date().toLocaleString('ru-RU');
}

function nowId(): string {
  return `${Date.now()}-${Math.round(Math.random() * 100000)}`;
}

function cleanOutput(value: string): string {
  return value.replace(/\r/g, '').trim();
}

function sizeText(bytes: number): string {
  if (bytes > 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function hashFile(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function parseKeyValue(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  raw.split(/\r?\n/).forEach((line) => {
    const eq = line.indexOf('=');
    if (eq <= 0) return;
    result[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  });
  return result;
}

function normalizeCore(value: string): MinecraftServerCore {
  const core = value.toLowerCase().trim();
  if (['vanilla', 'paper', 'purpur', 'spigot', 'fabric', 'forge', 'neoforge', 'unknown'].includes(core)) {
    return core as MinecraftServerCore;
  }
  return 'unknown';
}

function supportedExtensions(core: MinecraftServerCore): CoreDetection['supportedExtensions'] {
  if (core === 'paper' || core === 'purpur' || core === 'spigot') return 'plugins';
  if (core === 'fabric' || core === 'forge' || core === 'neoforge') return 'mods';
  if (core === 'vanilla') return 'datapacks';
  return 'none';
}

function makeCoreWarning(core: MinecraftServerCore): string {
  if (core === 'vanilla') {
    return 'Текущий сервер Vanilla. Плагины и моды недоступны. Доступны только datapacks или миграция на Paper/Fabric/Forge/NeoForge в отдельном этапе.';
  }
  if (core === 'unknown') return 'Тип ядра не определён. Установка плагинов и модов отключена до ручной проверки.';
  if (core === 'fabric' || core === 'forge' || core === 'neoforge') return 'Моды часто требуют такой же modpack у игроков. Если клиент не совпадает с сервером, игрок не сможет зайти.';
  return '';
}

function assertKindSupported(kind: ExtensionKind, core: MinecraftServerCore): void {
  const plugins = core === 'paper' || core === 'purpur' || core === 'spigot';
  const mods = core === 'fabric' || core === 'forge' || core === 'neoforge';
  if (kind === 'plugin' && !plugins) throw new Error('Плагины доступны только для Paper/Purpur/Spigot. Для Vanilla/Fabric/Forge/NeoForge установка plugin отключена.');
  if (kind === 'mod' && !mods) throw new Error('Моды доступны только для Fabric/Forge/NeoForge. Для Vanilla/Paper/Purpur/Spigot установка mod отключена.');
}

function targetDirectory(kind: ExtensionKind, serverPath: string): string {
  const safeServerPath = serverPath || '/home/iad/minecraft/server';
  return path.posix.join(safeServerPath, kind === 'plugin' ? 'plugins' : 'mods');
}

function parseExtensions(raw: string, kind: ExtensionKind): ExtensionItem[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = '', status = 'enabled', modified = '', size = '0', sha256 = '', remotePath = ''] = line.split('\t');
      const sizeBytes = Number(size) || 0;
      return {
        kind,
        name,
        status: status === 'disabled' ? 'disabled' : 'enabled',
        modified,
        sizeBytes,
        sizeText: sizeText(sizeBytes),
        sha256,
        path: remotePath
      };
    });
}

function findErrors(logs: string): VerificationResult {
  const lines = logs.split(/\r?\n/);
  const matches = lines.filter((line) => ERROR_PATTERNS.some((pattern) => line.toLowerCase().includes(pattern.toLowerCase())));
  return {
    state: matches.length > 0 ? 'warning' : 'ok',
    checkedAt: nowRu(),
    patterns: ERROR_PATTERNS.filter((pattern) => logs.toLowerCase().includes(pattern.toLowerCase())),
    logExcerpt: (matches.length ? matches : lines.slice(-60)).slice(-80).join('\n')
  };
}

export class ExtensionsApi {
  private readonly selections = new Map<string, { localPath: string; info: JarSelection }>();
  private readonly operations: ExtensionOperation[] = [];
  private restartRequired = false;

  constructor(private readonly ssh: SshClientManager) {}

  private async run(action: SafeAction, arg?: number, timeoutMs?: number) {
    const result = await this.ssh.exec(buildSafeCommand(action, arg), timeoutMs);
    if (result.code !== 0 && !['core-detect', 'java-version', 'logs'].includes(action)) {
      throw new Error(cleanOutput(result.stderr || result.stdout || `Команда завершилась с кодом ${result.code}`));
    }
    return result;
  }

  private async runExtension(action: ExtensionAction, kind: ExtensionKind, filename?: string, backupPath?: string, timeoutMs = 30000) {
    const result = await this.ssh.exec(buildExtensionCommand(action, kind, filename, backupPath), timeoutMs);
    if (result.code !== 0) throw new Error(cleanOutput(result.stderr || result.stdout || `Команда завершилась с кодом ${result.code}`));
    return result;
  }

  private addOperation(operation: Omit<ExtensionOperation, 'id' | 'timestamp'>): ExtensionOperation {
    const full: ExtensionOperation = { id: nowId(), timestamp: nowRu(), ...operation };
    this.operations.unshift(full);
    this.operations.splice(50);
    return full;
  }

  async detectCore(): Promise<CoreDetection> {
    const [coreRaw, versionRaw, javaRaw, serviceRaw] = await Promise.all([
      this.run('core-detect', undefined, 16000),
      this.run('version', undefined, 12000),
      this.run('java-version', undefined, 12000),
      this.run('status-show', undefined, 12000)
    ]);
    const parsed = parseKeyValue(coreRaw.stdout || coreRaw.stderr);
    const core = normalizeCore(parsed.CORE ?? 'unknown');
    const support = supportedExtensions(core);
    const config = this.ssh.getCurrentConfig();
    return {
      checkedAt: nowRu(),
      core,
      minecraftVersion: cleanOutput(parsed.MINECRAFT_VERSION || versionRaw.stdout || 'Не удалось определить'),
      javaVersion: cleanOutput(parsed.JAVA_VERSION || javaRaw.stdout || 'Не удалось определить'),
      serviceStatus: cleanOutput(serviceRaw.stdout || serviceRaw.stderr || 'unknown'),
      serverPath: parsed.MC_DIR || config?.minecraftPath || '/home/iad/minecraft/server',
      launchCommand: parsed.LAUNCH_COMMAND || 'Не удалось определить',
      supportedExtensions: support,
      pluginsSupported: support === 'plugins',
      modsSupported: support === 'mods',
      warning: makeCoreWarning(core),
      raw: cleanOutput(coreRaw.stdout || coreRaw.stderr)
    };
  }

  async list(kind: ExtensionKind): Promise<ExtensionItem[]> {
    sanitizeExtensionKind(kind);
    const result = await this.runExtension('extensions-list', kind, undefined, undefined, 18000);
    return parseExtensions(result.stdout || result.stderr, kind);
  }

  async overview(): Promise<ExtensionOverview> {
    const core = await this.detectCore();
    const [plugins, mods] = await Promise.all([
      this.list('plugin').catch(() => []),
      this.list('mod').catch(() => [])
    ]);
    return {
      core,
      plugins,
      mods,
      operations: [...this.operations],
      restartRequired: this.restartRequired,
      lastOperation: this.operations[0]
    };
  }

  async selectJar(kind: ExtensionKind, localPath: string): Promise<JarSelection> {
    sanitizeExtensionKind(kind);
    const core = await this.detectCore();
    assertKindSupported(kind, core.core);

    const filename = sanitizeUploadFilename(path.basename(localPath));
    const stat = fs.statSync(localPath);
    if (!stat.isFile()) throw new Error('Выбранный путь не является файлом.');
    if (stat.size <= 0) throw new Error('Файл пустой.');
    if (stat.size > MAX_JAR_BYTES) throw new Error('Файл больше лимита 250 MB.');

    const sha256 = await hashFile(localPath);
    const targetDir = targetDirectory(kind, core.serverPath);
    const targetPath = path.posix.join(targetDir, filename);
    await this.ssh.ensureRemoteDirectory(targetDir);
    const exists = await this.ssh.remoteExists(targetPath);
    const token = nowId();
    const info: JarSelection = {
      token,
      kind,
      filename,
      sizeBytes: stat.size,
      sizeText: sizeText(stat.size),
      sha256,
      targetDirectory: targetDir,
      targetPath,
      exists,
      suggestedName: exists ? makeRenamedJarFilename(filename) : filename,
      warning: kind === 'mod' ? 'Моды часто требуют такой же modpack у игроков.' : ''
    };
    this.selections.set(token, { localPath, info });
    return info;
  }

  async uploadJar(request: UploadJarRequest): Promise<ExtensionOperation> {
    const selected = this.selections.get(request.token);
    if (!selected) throw new Error('Выбор .jar устарел. Выберите файл заново.');

    const kind = sanitizeExtensionKind(selected.info.kind);
    const core = await this.detectCore();
    assertKindSupported(kind, core.core);

    const mode: UploadConflictMode = request.conflictMode;
    if (selected.info.exists && mode === 'cancel') throw new Error('Файл уже существует. Выберите Replace with backup или Upload as new name.');

    let finalName = selected.info.filename;
    if (selected.info.exists && mode === 'rename') {
      finalName = sanitizeUploadFilename(request.newName || selected.info.suggestedName);
    }
    const targetDir = targetDirectory(kind, core.serverPath);
    const remotePath = path.posix.join(targetDir, finalName);
    const remoteExists = await this.ssh.remoteExists(remotePath);
    if (remoteExists && mode !== 'replace') throw new Error('Файл с таким именем уже существует.');

    let backupPath = '';
    let operation: ExtensionOperationType = 'upload';
    if (remoteExists && mode === 'replace') {
      const backup = await this.runExtension('extension-backup', kind, finalName, undefined, 30000);
      backupPath = cleanOutput(backup.stdout || backup.stderr);
      operation = 'replace';
    }

    await this.ssh.ensureRemoteDirectory(targetDir);
    await this.ssh.uploadFile(selected.localPath, remotePath);
    await this.ssh.chmod(remotePath, 0o644);
    this.restartRequired = true;

    const result = this.addOperation({
      operation,
      kind,
      file: finalName,
      result: 'success',
      backupPath,
      message: `${kind === 'plugin' ? 'Plugin' : 'Mod'} загружен. Требуется restart по отдельной кнопке.`,
      restartRequired: true
    });
    this.selections.delete(request.token);
    return result;
  }

  async fileAction(type: 'disable' | 'enable' | 'delete', request: ExtensionFileActionRequest): Promise<ExtensionOperation> {
    const kind = sanitizeExtensionKind(request.kind);
    const filename = sanitizeJarFilename(request.filename);
    const core = await this.detectCore();
    assertKindSupported(kind, core.core);

    let backupPath = '';
    if (type === 'delete') {
      const backup = await this.runExtension('extension-backup', kind, filename, undefined, 30000);
      backupPath = cleanOutput(backup.stdout || backup.stderr);
    }

    const action = type === 'disable' ? 'extension-disable' : type === 'enable' ? 'extension-enable' : 'extension-delete';
    await this.runExtension(action, kind, filename, undefined, 30000);
    this.restartRequired = true;
    return this.addOperation({
      operation: type,
      kind,
      file: filename,
      result: 'success',
      backupPath,
      message: type === 'delete' ? 'Файл удалён после backup. Требуется restart.' : 'Состояние файла изменено. Требуется restart.',
      restartRequired: true
    });
  }

  async verifyAfterRestart(): Promise<VerificationResult> {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    const logs = await this.run('logs', 200, 24000);
    const result = findErrors(logs.stdout || logs.stderr);
    const last = this.operations[0];
    if (last) {
      last.verifyResult = result;
      last.result = result.state === 'warning' ? 'warning' : last.result;
    }
    this.addOperation({
      operation: 'verify',
      kind: last?.kind ?? 'plugin',
      file: last?.file ?? 'logs/latest.log',
      result: result.state === 'warning' ? 'warning' : 'success',
      backupPath: last?.backupPath ?? '',
      message: result.state === 'warning' ? 'В логах найдены признаки ошибок загрузки.' : 'Проверка логов после restart без критичных паттернов.',
      restartRequired: false,
      verifyResult: result
    });
    this.restartRequired = false;
    return result;
  }

  async rollbackLast(): Promise<RollbackResult> {
    const last = this.operations.find((item) => ['upload', 'replace', 'disable', 'enable', 'delete'].includes(item.operation));
    if (!last) throw new Error('Нет операции для rollback.');

    const kind = sanitizeExtensionKind(last.kind);
    const filename = sanitizeJarFilename(last.file);
    if (last.operation === 'upload') {
      await this.runExtension('extension-delete', kind, filename, undefined, 30000);
    } else if (last.operation === 'replace' || last.operation === 'delete') {
      if (!last.backupPath) throw new Error('У последней операции нет backup для восстановления.');
      await this.runExtension('extension-restore', kind, filename, last.backupPath, 30000);
    } else if (last.operation === 'disable') {
      await this.runExtension('extension-enable', kind, filename.endsWith('.disabled') ? filename : `${filename}.disabled`, undefined, 30000);
    } else if (last.operation === 'enable') {
      const enabledName = filename.endsWith('.disabled') ? filename.slice(0, -'.disabled'.length) : filename;
      await this.runExtension('extension-disable', kind, enabledName, undefined, 30000);
    }

    this.restartRequired = true;
    const operation = this.addOperation({
      operation: 'rollback',
      kind,
      file: filename,
      result: 'success',
      backupPath: last.backupPath,
      message: 'Rollback выполнен. Restart выполняется только отдельным подтверждением пользователя.',
      restartRequired: true
    });
    return { operation };
  }
}
