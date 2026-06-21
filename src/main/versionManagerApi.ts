import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { get as httpsGet } from 'node:https';
import type {
  CurrentInstallation,
  JavaCompatibility,
  MigrationHistoryEntry,
  MinecraftServerCore,
  ProfileCreateRequest,
  ProfileCreateResult,
  ProfilePreflight,
  ProfileSummary,
  ProfileSwitchResult,
  RollbackProfileResult,
  ServerProfileType,
  VerificationResult,
  VersionCatalog,
  VersionCatalogItem,
  VersionCatalogKind,
  VersionManagerOverview
} from './types.js';
import { buildProfileCommand, buildSafeCommand, sanitizeProfileId } from './safeCommands.js';
import { SshClientManager } from './sshClient.js';

const MOJANG_MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const PAPER_PROJECT = 'https://api.papermc.io/v2/projects/paper';
const FABRIC_LOADERS = 'https://meta.fabricmc.net/v2/versions/loader';
const FABRIC_INSTALLERS = 'https://meta.fabricmc.net/v2/versions/installer';
const MAX_DOWNLOAD_BYTES = 320 * 1024 * 1024;

type MojangManifest = {
  latest?: { release?: string; snapshot?: string };
  versions?: Array<{ id: string; type: 'release' | 'snapshot' | 'old_alpha' | 'old_beta'; url: string }>;
};

type MojangVersionInfo = {
  downloads?: { server?: { url: string; sha1: string; size: number } };
};

type PaperProject = { versions?: string[] };
type PaperBuilds = { builds?: Array<{ build: number; channel?: string; downloads?: { application?: { name: string; sha256?: string } } }> };
type FabricVersion = { version: string; stable?: boolean };

function nowRu(): string {
  return new Date().toLocaleString('ru-RU', { hour12: false });
}

function nowId(): string {
  return `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

function clean(value: string): string {
  return value.replace(/\r/g, '').trim();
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
  const lower = value.toLowerCase();
  if (['vanilla', 'paper', 'purpur', 'spigot', 'fabric', 'forge', 'neoforge'].includes(lower)) return lower as MinecraftServerCore;
  return 'unknown';
}

function normalizeProfileType(value: string): ServerProfileType {
  const lower = value.toLowerCase();
  if (['vanilla', 'paper', 'fabric', 'forge', 'neoforge', 'purpur', 'spigot'].includes(lower)) return lower as ServerProfileType;
  return 'vanilla';
}

function parseJavaMajor(javaVersion: string): number {
  const match = javaVersion.match(/version\s+"(?:(1)\.)?(\d+)/i);
  if (!match) return 0;
  return Number(match[2]) || 0;
}

function compareMcVersion(a: string, b: string): number {
  const pa = a.split('.').map((x) => Number(x.replace(/\D.*$/, '')) || 0);
  const pb = b.split('.').map((x) => Number(x.replace(/\D.*$/, '')) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da - db;
  }
  return 0;
}

function requiredJavaFor(mcVersion: string): string {
  if (compareMcVersion(mcVersion, '1.20.5') >= 0) return 'Java 21+';
  if (compareMcVersion(mcVersion, '1.18') >= 0) return 'Java 17+';
  return 'Java 8/11/17 в зависимости от версии';
}

function javaCompatible(javaVersion: string, mcVersion: string): JavaCompatibility {
  const major = parseJavaMajor(javaVersion);
  const required = requiredJavaFor(mcVersion);
  let ok = true;
  let warning = '';
  if (compareMcVersion(mcVersion, '1.20.5') >= 0 && major > 0 && major < 21) {
    ok = false;
    warning = 'Для выбранной версии Minecraft обычно нужна Java 21+. Автоустановка Java запрещена в v0.3.';
  } else if (compareMcVersion(mcVersion, '1.18') >= 0 && major > 0 && major < 17) {
    ok = false;
    warning = 'Для выбранной версии Minecraft обычно нужна Java 17+. Автоустановка Java запрещена в v0.3.';
  } else if (major === 0) {
    ok = false;
    warning = 'Не удалось определить Java. Проверьте java -version на Ubuntu.';
  }
  return { required, current: javaVersion || 'Не удалось определить', ok, warning };
}

function runCommandFor(type: ServerProfileType): string {
  if (type === 'fabric') return 'java -Xms2G -Xmx4G -jar fabric-server-launch.jar nogui';
  if (type === 'forge' || type === 'neoforge') return './run.sh nogui';
  return 'java -Xms2G -Xmx4G -jar server.jar nogui';
}

function profilePath(id: string): string {
  return `/home/iad/minecraft/profiles/${id}`;
}

function safeProfileName(input: string, type: ServerProfileType, mcVersion: string): string {
  const base = input.trim() || `${type}-${mcVersion}`;
  return sanitizeProfileId(base.toLowerCase().replace(/\s+/g, '-'));
}

function createFetchError(url: string, status?: number): Error {
  return new Error(`Не удалось загрузить официальный каталог/артефакт: ${url}${status ? ` (HTTP ${status})` : ''}`);
}

async function fetchJson<T>(url: string, redirects = 0): Promise<T> {
  if (redirects > 4) throw new Error('Слишком много redirects при загрузке official endpoint.');
  return new Promise<T>((resolve, reject) => {
    httpsGet(url, { headers: { 'User-Agent': 'Minecraft-Local-Control/0.3' } }, (res) => {
      const location = res.headers.location;
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && location) {
        res.resume();
        void fetchJson<T>(location, redirects + 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(createFetchError(url, res.statusCode));
        return;
      }
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(raw) as T); } catch (error) { reject(error); }
      });
    }).on('error', reject);
  });
}

async function downloadFile(url: string, target: string, redirects = 0): Promise<void> {
  if (redirects > 4) throw new Error('Слишком много redirects при загрузке server artifact.');
  await new Promise<void>((resolve, reject) => {
    httpsGet(url, { headers: { 'User-Agent': 'Minecraft-Local-Control/0.3' } }, (res) => {
      const location = res.headers.location;
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && location) {
        res.resume();
        void downloadFile(location, target, redirects + 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(createFetchError(url, res.statusCode));
        return;
      }
      const length = Number(res.headers['content-length'] ?? 0);
      if (length > MAX_DOWNLOAD_BYTES) {
        res.resume();
        reject(new Error('Артефакт слишком большой для безопасной загрузки v0.3.'));
        return;
      }
      let received = 0;
      const out = createWriteStream(target);
      res.on('data', (chunk: Buffer) => {
        received += chunk.length;
        if (received > MAX_DOWNLOAD_BYTES) {
          res.destroy(new Error('Артефакт превысил лимит 320 MB.'));
        }
      });
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve()));
      out.on('error', reject);
      res.on('error', reject);
    }).on('error', reject);
  });
}

async function sha256File(localPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const input = fs.createReadStream(localPath);
    input.on('data', (chunk) => hash.update(chunk));
    input.on('end', () => resolve(hash.digest('hex')));
    input.on('error', reject);
  });
}

function parseProfiles(raw: string, activeId: string): ProfileSummary[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [id = '', type = 'vanilla', version = 'unknown', loader = '-', build = '-', createdAt = '', source = '', run = ''] = line.split('\t');
      const profileType = normalizeProfileType(type);
      return {
        id,
        type: profileType,
        minecraftVersion: version,
        loaderVersion: loader,
        build,
        path: profilePath(id),
        active: id === activeId,
        createdAt,
        source,
        runCommand: run || runCommandFor(profileType),
        warnings: []
      };
    });
}

function verifyFromLogs(logs: string): VerificationResult {
  const patterns = ['ERROR', 'Exception', 'Crash', 'Failed to load', 'Incompatible', 'UnsupportedClassVersionError', 'ModLoadingException', 'InvalidPluginException', 'Could not load plugin'];
  const lower = logs.toLowerCase();
  const found = patterns.filter((pattern) => lower.includes(pattern.toLowerCase()));
  return { state: found.length ? 'warning' : 'ok', checkedAt: nowRu(), patterns: found, logExcerpt: logs.split(/\r?\n/).slice(-120).join('\n') };
}

export class VersionManagerApi {
  private readonly history: MigrationHistoryEntry[] = [];

  constructor(private readonly ssh: SshClientManager) {}

  private async runProfile(action: Parameters<typeof buildProfileCommand>[0], args: Record<string, string | boolean | number | undefined> = {}, timeoutMs = 30000) {
    const result = await this.ssh.exec(buildProfileCommand(action, args), timeoutMs);
    if (result.code !== 0) throw new Error(clean(result.stderr || result.stdout || `Команда ${action} завершилась с кодом ${result.code}`));
    return result;
  }

  private async runSafe(action: Parameters<typeof buildSafeCommand>[0], arg?: number, timeoutMs = 30000) {
    const result = await this.ssh.exec(buildSafeCommand(action, arg), timeoutMs);
    if (result.code !== 0 && !['version', 'logs', 'status-show'].includes(action)) throw new Error(clean(result.stderr || result.stdout || `Команда ${action} завершилась с кодом ${result.code}`));
    return result;
  }

  async getCurrentInstallation(): Promise<CurrentInstallation> {
    const [detectRaw, coreRaw, statusRaw, javaRaw] = await Promise.all([
      this.runProfile('profiles-detect', {}, 18000),
      this.runSafe('core-detect', undefined, 18000),
      this.runSafe('status-show', undefined, 16000),
      this.runSafe('java-version', undefined, 12000)
    ]);
    const profile = parseKeyValue(detectRaw.stdout || detectRaw.stderr);
    const core = parseKeyValue(coreRaw.stdout || coreRaw.stderr);
    const activeState = /ActiveState=active/i.test(statusRaw.stdout);
    const mcVersion = clean(core.MINECRAFT_VERSION || profile.MINECRAFT_VERSION || 'Не удалось определить');
    const javaVersion = clean(core.JAVA_VERSION || javaRaw.stdout || 'Не удалось определить');
    const mode = (profile.MODE || 'unknown') as CurrentInstallation['mode'];
    const warnings: string[] = [];
    if (mode !== 'profile-wrapper') warnings.push('Сейчас сервер работает в legacy/partial mode. Для безопасного switch профилей нужно явно включить profile wrapper.');
    if (profile.WRAPPER_READY !== 'yes') warnings.push('Profile wrapper ещё не активирован. Switch будет недоступен до подготовки wrapper.');
    const javaCompatibility = javaCompatible(javaVersion, mcVersion);
    if (!javaCompatibility.ok) warnings.push(javaCompatibility.warning);
    return {
      checkedAt: nowRu(),
      path: profile.ACTIVE_PATH || profile.LEGACY_PATH || '/home/iad/minecraft/server',
      mode,
      activeProfileId: profile.ACTIVE_PROFILE || 'legacy-server',
      previousProfileId: profile.PREVIOUS_PROFILE || '',
      core: normalizeCore(core.CORE || profile.CORE || 'unknown'),
      minecraftVersion: mcVersion,
      javaVersion,
      javaCompatibility,
      serviceStatus: clean(statusRaw.stdout || statusRaw.stderr),
      serviceActive: activeState,
      worldName: profile.WORLD_NAME || 'world',
      pluginsPresent: profile.PLUGINS_PRESENT === 'yes' || core.PLUGINS_DIR === 'present',
      modsPresent: profile.MODS_PRESENT === 'yes' || core.MODS_DIR === 'present',
      datapacksPresent: profile.DATAPACKS_PRESENT === 'yes',
      lastSuccessfulStart: profile.LAST_SUCCESSFUL_START || 'Не удалось определить',
      launchCommand: core.LAUNCH_COMMAND || profile.LAUNCH_COMMAND || 'Не удалось определить',
      warnings,
      raw: clean(`${detectRaw.stdout}\n${coreRaw.stdout}`)
    };
  }

  async listProfiles(): Promise<ProfileSummary[]> {
    const current = await this.getCurrentInstallation();
    const result = await this.runProfile('profiles-list', {}, 16000);
    return parseProfiles(result.stdout || result.stderr, current.activeProfileId);
  }

  async overview(): Promise<VersionManagerOverview> {
    const current = await this.getCurrentInstallation();
    const profiles = await this.runProfile('profiles-list', {}, 16000).then((r) => parseProfiles(r.stdout || r.stderr, current.activeProfileId)).catch(() => []);
    return { current, profiles, history: [...this.history] };
  }

  async installWrapper(): Promise<CurrentInstallation> {
    await this.runProfile('profiles-install-wrapper', {}, 30000);
    return this.getCurrentInstallation();
  }

  async getCatalog(kind: VersionCatalogKind, selectedMinecraftVersion?: string, showSnapshots = false, showExperimental = false): Promise<VersionCatalog> {
    if (kind === 'vanilla') {
      const manifest = await fetchJson<MojangManifest>(MOJANG_MANIFEST);
      const items: VersionCatalogItem[] = (manifest.versions ?? [])
        .filter((item) => showSnapshots || item.type === 'release')
        .slice(0, 120)
        .map((item) => ({ id: item.id, label: item.id, type: item.type, stable: item.type === 'release', url: item.url, warning: item.type !== 'release' ? 'Snapshot/old version: использовать только с отдельным backup.' : undefined }));
      return { kind, checkedAt: nowRu(), source: MOJANG_MANIFEST, items };
    }

    if (kind === 'paper') {
      const project = await fetchJson<PaperProject>(PAPER_PROJECT);
      const versions = (project.versions ?? []).slice().reverse();
      const items: VersionCatalogItem[] = versions.slice(0, 120).map((version) => ({ id: version, label: version, type: 'stable', stable: true }));
      let builds: VersionCatalogItem[] = [];
      if (selectedMinecraftVersion) {
        const buildData = await fetchJson<PaperBuilds>(`${PAPER_PROJECT}/versions/${encodeURIComponent(selectedMinecraftVersion)}/builds`);
        builds = (buildData.builds ?? [])
          .filter((build) => showExperimental || (build.channel ?? 'default').toLowerCase() !== 'experimental')
          .slice(-30)
          .reverse()
          .map((build) => ({
            id: String(build.build),
            label: `build ${build.build}${build.channel ? ` (${build.channel})` : ''}`,
            type: (build.channel ?? '').toLowerCase() === 'experimental' ? 'experimental' : 'stable',
            stable: (build.channel ?? '').toLowerCase() !== 'experimental',
            build: build.build,
            url: `${PAPER_PROJECT}/versions/${encodeURIComponent(selectedMinecraftVersion)}/builds/${build.build}/downloads/paper-${selectedMinecraftVersion}-${build.build}.jar`,
            sha1: build.downloads?.application?.sha256
          }));
      }
      return { kind, selectedMinecraftVersion, checkedAt: nowRu(), source: PAPER_PROJECT, items, builds };
    }

    if (kind === 'fabric') {
      const [loaders, installers] = await Promise.all([fetchJson<FabricVersion[]>(FABRIC_LOADERS), fetchJson<FabricVersion[]>(FABRIC_INSTALLERS)]);
      const items: VersionCatalogItem[] = loaders
        .filter((item) => showExperimental || item.stable !== false)
        .slice(0, 60)
        .map((item) => ({ id: item.version, label: `loader ${item.version}`, type: 'loader', stable: item.stable !== false, loaderVersion: item.version }));
      const builds: VersionCatalogItem[] = installers
        .filter((item) => showExperimental || item.stable !== false)
        .slice(0, 20)
        .map((item) => ({ id: item.version, label: `installer ${item.version}`, type: 'installer', stable: item.stable !== false, installerVersion: item.version }));
      return { kind, selectedMinecraftVersion, checkedAt: nowRu(), source: `${FABRIC_LOADERS} + ${FABRIC_INSTALLERS}`, items, builds, disabledReason: 'Автоматическое создание Fabric профиля оставлено disabled в v0.3 до отдельного теста совместимости loader/client modpack.' };
    }

    return {
      kind,
      selectedMinecraftVersion,
      checkedAt: nowRu(),
      source: 'manual-safe-only',
      items: [{ id: 'manual', label: 'Manual staged profile only', type: 'manual', stable: false, warning: 'Forge/NeoForge автоматизация отключена в v0.3: требуется отдельный безопасный этап.' }],
      disabledReason: 'Forge/NeoForge в v0.3 не устанавливаются автоматически. Разрешён только будущий manual-safe profile после отдельного ТЗ.'
    };
  }

  private async resolveArtifact(request: ProfileCreateRequest): Promise<{ url: string; sha1?: string; localName: string; remoteName: string; build?: string; loader?: string }> {
    if (request.type === 'vanilla') {
      const manifest = await fetchJson<MojangManifest>(MOJANG_MANIFEST);
      const version = manifest.versions?.find((item) => item.id === request.minecraftVersion);
      if (!version) throw new Error('Выбранная Vanilla версия не найдена в Mojang manifest.');
      if (version.type !== 'release' && !request.allowSnapshots) throw new Error('Snapshot/experimental версии скрыты. Включите allow snapshots явно.');
      const info = await fetchJson<MojangVersionInfo>(version.url);
      const server = info.downloads?.server;
      if (!server?.url) throw new Error('Для выбранной версии нет server.jar в Mojang manifest.');
      return { url: server.url, sha1: server.sha1, localName: `vanilla-${request.minecraftVersion}.jar`, remoteName: 'server.jar' };
    }

    if (request.type === 'paper') {
      if (!request.paperBuild) throw new Error('Для Paper нужно выбрать stable build.');
      const url = `${PAPER_PROJECT}/versions/${encodeURIComponent(request.minecraftVersion)}/builds/${request.paperBuild}/downloads/paper-${request.minecraftVersion}-${request.paperBuild}.jar`;
      return { url, sha1: request.sha1, localName: `paper-${request.minecraftVersion}-${request.paperBuild}.jar`, remoteName: 'server.jar', build: String(request.paperBuild) };
    }

    throw new Error('В v0.3 автоматическое создание профиля реализовано только для Vanilla и Paper. Fabric/Forge/NeoForge отключены до отдельного безопасного этапа.');
  }

  async createProfile(request: ProfileCreateRequest): Promise<ProfileCreateResult> {
    if (!request.acceptEula) throw new Error('Нужно явно подтвердить EULA перед созданием профиля.');
    if (request.type !== 'vanilla' && request.type !== 'paper') {
      throw new Error('В v0.3 создание профиля разрешено только для Vanilla и Paper. Fabric/Forge/NeoForge disabled/manual-safe.');
    }
    if (request.type === 'paper' && request.allowExperimental) throw new Error('Experimental Paper builds скрыты по умолчанию и не устанавливаются в v0.3.');
    const id = safeProfileName(request.profileName, request.type, request.minecraftVersion);
    const artifact = await this.resolveArtifact(request);
    const prepared = await this.runProfile('profile-prepare', {
      id,
      type: request.type,
      version: request.minecraftVersion,
      copyWorld: request.copyWorld,
      copySettings: request.copySettings,
      copyLists: request.copyLists,
      copyExtensions: request.copyExtensions,
      acceptEula: request.acceptEula
    }, 120000);
    const remoteDir = clean(prepared.stdout || profilePath(id));
    const localTemp = path.join(os.tmpdir(), `minecraft-local-control-${Date.now()}-${artifact.localName}`);
    try {
      await downloadFile(artifact.url, localTemp);
      const artifactSha256 = await sha256File(localTemp);
      const remotePath = `${remoteDir}/${artifact.remoteName}`;
      await this.ssh.uploadFile(localTemp, remotePath);
      await this.ssh.chmod(remotePath, 0o644);
      await this.runProfile('profile-set-meta', {
        id,
        type: request.type,
        version: request.minecraftVersion,
        loader: artifact.loader,
        build: artifact.build
      }, 30000);
      const profile: ProfileSummary = {
        id,
        type: request.type,
        minecraftVersion: request.minecraftVersion,
        loaderVersion: artifact.loader || '-',
        build: artifact.build || '-',
        path: remoteDir,
        active: false,
        createdAt: nowRu(),
        source: artifact.url,
        runCommand: runCommandFor(request.type),
        warnings: request.copyExtensions ? ['Plugins/mods были скопированы только по явному выбору. Проверьте совместимость перед запуском.'] : []
      };
      return { profile, artifactPath: remotePath, artifactSha256, message: `Профиль ${id} создан в staged directory. Текущий сервер не переключён.`, warnings: profile.warnings };
    } finally {
      fs.rmSync(localTemp, { force: true });
    }
  }

  async preflightSwitch(profileId: string): Promise<ProfilePreflight> {
    const id = sanitizeProfileId(profileId);
    const [current, profiles] = await Promise.all([this.getCurrentInstallation(), this.listProfiles()]);
    const target = profiles.find((profile) => profile.id === id);
    if (!target) throw new Error('Профиль не найден.');
    const warnings: string[] = [];
    let blockedReason = '';
    if (current.mode !== 'profile-wrapper') blockedReason = 'Profile wrapper не активирован. Сначала выполните подготовку wrapper/symlink mode.';
    if (compareMcVersion(target.minecraftVersion, current.minecraftVersion) < 0) blockedReason = 'Downgrade версии заблокирован по умолчанию в v0.3.';
    if (current.core !== 'vanilla' && target.type === 'vanilla') warnings.push('Переход к Vanilla может оставить plugin/mod конфиги неиспользуемыми. Мир с модами может не загрузиться.');
    const java = javaCompatible(current.javaVersion, target.minecraftVersion);
    if (!java.ok) blockedReason = java.warning;
    await this.runProfile('profile-preflight', { id }, 16000);
    return { targetProfile: target, current, allowed: !blockedReason, backupRequired: true, stagedTestAvailable: current.mode === 'profile-wrapper', blockedReason, warnings };
  }

  async switchProfile(profileId: string): Promise<ProfileSwitchResult> {
    const id = sanitizeProfileId(profileId);
    const preflight = await this.preflightSwitch(id);
    if (!preflight.allowed) throw new Error(preflight.blockedReason || 'Switch заблокирован preflight gate.');
    const from = preflight.current.activeProfileId;
    const backup = await this.runProfile('profile-backup-current', {}, 120000).then((r) => clean(r.stdout || r.stderr));
    await this.runSafe('stop', undefined, 45000).catch(() => undefined);
    await this.runProfile('profile-test', { id }, 150000);
    await this.runProfile('profile-switch', { id }, 30000);
    await this.runSafe('start', undefined, 45000);
    await new Promise((resolve) => setTimeout(resolve, 1800));
    const logs = await this.runSafe('logs', 200, 20000).then((r) => r.stdout || r.stderr).catch((error) => String(error));
    const verify = verifyFromLogs(logs);
    const result: ProfileSwitchResult = { timestamp: nowRu(), fromProfile: from, toProfile: id, backupPath: backup, switched: true, verify, message: `Активный профиль переключён на ${id}.`, warnings: verify.state === 'warning' ? ['В логах найдены warning/error patterns. Проверьте сервер и при необходимости откатитесь.'] : [] };
    this.history.unshift({ id: nowId(), timestamp: result.timestamp, fromProfile: from, toProfile: id, result: verify.state === 'ok' ? 'success' : 'warning', backupPath: backup, logsSummary: verify.logExcerpt.slice(-1200), rollbackAvailable: true });
    this.history.splice(50);
    return result;
  }

  async rollbackProfile(): Promise<RollbackProfileResult> {
    const current = await this.getCurrentInstallation();
    if (!current.previousProfileId) throw new Error('previous-profile.json пустой. Откат недоступен.');
    await this.runSafe('stop', undefined, 45000).catch(() => undefined);
    await this.runProfile('profile-rollback', {}, 30000);
    await this.runSafe('start', undefined, 45000);
    await new Promise((resolve) => setTimeout(resolve, 1800));
    const logs = await this.runSafe('logs', 200, 20000).then((r) => r.stdout || r.stderr).catch((error) => String(error));
    const verify = verifyFromLogs(logs);
    const result: RollbackProfileResult = { timestamp: nowRu(), fromProfile: current.activeProfileId, toProfile: current.previousProfileId, switched: true, verify, message: `Откат выполнен к профилю ${current.previousProfileId}.`, warnings: verify.state === 'warning' ? ['После rollback в логах есть warning/error patterns. Проверьте journalctl.'] : [] };
    this.history.unshift({ id: nowId(), timestamp: result.timestamp, fromProfile: result.fromProfile, toProfile: result.toProfile, result: verify.state === 'ok' ? 'success' : 'warning', backupPath: '', logsSummary: verify.logExcerpt.slice(-1200), rollbackAvailable: false });
    this.history.splice(50);
    return result;
  }
}
