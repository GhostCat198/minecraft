export type ConnectionConfig = {
  host: string;
  port: number;
  username: string;
  minecraftPath: string;
  serviceName: string;
};

export type ConnectionSecrets = {
  password: string;
};

export type ConnectRequest = ConnectionConfig & ConnectionSecrets;

export type SafeAction =
  | 'diagnostics'
  | 'status'
  | 'status-full'
  | 'status-show'
  | 'is-enabled'
  | 'last-error'
  | 'start'
  | 'stop'
  | 'restart'
  | 'logs'
  | 'listen'
  | 'properties-read'
  | 'properties-write-safe'
  | 'backup'
  | 'backup-quick'
  | 'backup-full'
  | 'backups-list'
  | 'version'
  | 'core-detect'
  | 'java-version';

export type ExtensionKind = 'plugin' | 'mod';

export type MinecraftServerCore =
  | 'vanilla'
  | 'paper'
  | 'purpur'
  | 'spigot'
  | 'fabric'
  | 'forge'
  | 'neoforge'
  | 'unknown';

export type ExtensionAction =
  | 'extensions-list'
  | 'extension-backup'
  | 'extension-disable'
  | 'extension-enable'
  | 'extension-delete'
  | 'extension-restore';

export type UploadConflictMode = 'cancel' | 'replace' | 'rename';

export type CommandResult = {
  command: string;
  stdout: string;
  stderr: string;
  code: number | null;
};

export type ServerRuntimeState = 'online' | 'offline' | 'starting' | 'failed' | 'unknown';

export type MinecraftStatus = {
  connected: boolean;
  runtimeState: ServerRuntimeState;
  serviceActive: boolean;
  serviceState: string;
  activeState: string;
  subState: string;
  mainPid: string;
  execMainStatus: string;
  nRestarts: string;
  serviceEnabled: string;
  listenState: 'listening' | 'not-listening' | 'unknown';
  version: string;
  expectedVersion: string;
  versionWarning: string;
  warning: string;
  lastError: string;
  uptime: string;
  address: string;
  serviceName: string;
  recentLogs: string;
  statusFull: string;
};

export type DiagnosticItem = {
  label: string;
  ok: boolean;
  value: string;
  details?: string;
};

export type ConnectionDiagnostics = {
  checkedAt: string;
  items: DiagnosticItem[];
  raw: string;
};

export type PropertyKind = 'string' | 'number' | 'boolean' | 'readonly-number';

export type PropertyRow = {
  key: string;
  value: string;
  editable: boolean;
  kind: PropertyKind;
  description: string;
  min?: number;
  max?: number;
  recommended?: string;
  warning?: string;
};

export type PropertiesSaveRequest = {
  values: Record<string, string>;
};

export type PropertiesSaveResult = {
  backupPath: string;
  changedKeys: string[];
  restartRecommended: boolean;
  stdout: string;
};

export type BackupMode = 'quick' | 'full';

export type BackupEntry = {
  modified: string;
  sizeBytes: number;
  sizeText: string;
  path: string;
  name: string;
};

export type LogFilter = 'ALL' | 'ERROR' | 'WARN' | 'joined' | 'left' | 'Done';

export type CoreDetection = {
  checkedAt: string;
  core: MinecraftServerCore;
  minecraftVersion: string;
  javaVersion: string;
  serviceStatus: string;
  serverPath: string;
  launchCommand: string;
  supportedExtensions: 'datapacks' | 'plugins' | 'mods' | 'none';
  pluginsSupported: boolean;
  modsSupported: boolean;
  warning: string;
  raw: string;
};

export type ExtensionItem = {
  kind: ExtensionKind;
  name: string;
  status: 'enabled' | 'disabled';
  sizeBytes: number;
  sizeText: string;
  modified: string;
  sha256: string;
  path: string;
};

export type JarSelection = {
  token: string;
  kind: ExtensionKind;
  filename: string;
  sizeBytes: number;
  sizeText: string;
  sha256: string;
  targetDirectory: string;
  targetPath: string;
  exists: boolean;
  suggestedName: string;
  warning: string;
};

export type UploadJarRequest = {
  token: string;
  conflictMode: UploadConflictMode;
  newName?: string;
};

export type ExtensionOperationType =
  | 'upload'
  | 'replace'
  | 'disable'
  | 'enable'
  | 'delete'
  | 'rollback'
  | 'backup'
  | 'verify';

export type ExtensionOperation = {
  id: string;
  timestamp: string;
  operation: ExtensionOperationType;
  kind: ExtensionKind;
  file: string;
  result: 'success' | 'warning' | 'failed';
  backupPath: string;
  message: string;
  restartRequired: boolean;
  verifyResult?: VerificationResult;
};

export type VerificationResult = {
  state: 'ok' | 'warning';
  checkedAt: string;
  patterns: string[];
  logExcerpt: string;
};

export type ExtensionOverview = {
  core: CoreDetection;
  plugins: ExtensionItem[];
  mods: ExtensionItem[];
  operations: ExtensionOperation[];
  restartRequired: boolean;
  lastOperation?: ExtensionOperation;
};

export type ExtensionFileActionRequest = {
  kind: ExtensionKind;
  filename: string;
};

export type RollbackResult = {
  operation: ExtensionOperation;
  verifyResult?: VerificationResult;
};


export type RconPreflightStatus = 'disabled' | 'restart-required' | 'auth-failed' | 'connected' | 'service-offline' | 'port-unavailable' | 'unknown';

export type RconConfig = {
  enableRcon: boolean;
  port: number;
  passwordSet: boolean;
  passwordMasked: string;
  restartRequired: boolean;
  backupPath: string;
};

export type RconPreflight = {
  checkedAt: string;
  status: RconPreflightStatus;
  serviceActive: boolean;
  serverPropertiesFound: boolean;
  enableRcon: boolean;
  port: number;
  passwordSet: boolean;
  localPortListening: boolean;
  authOk: boolean;
  listResult: string;
  warning: string;
  raw: string;
};

export type RconEnableResult = {
  backupPath: string;
  port: number;
  generatedPassword: string;
  passwordMasked: string;
  restartRequired: boolean;
  stdout: string;
};

export type PlayerListResult = {
  online: number;
  max: number;
  players: string[];
  raw: string;
  checkedAt: string;
};

export type RconActionType =
  | 'preflight'
  | 'enable-rcon'
  | 'test'
  | 'list'
  | 'say'
  | 'save-all'
  | 'whitelist-on'
  | 'whitelist-off'
  | 'whitelist-list'
  | 'whitelist-add'
  | 'whitelist-remove'
  | 'whitelist-reload'
  | 'op'
  | 'deop'
  | 'kick'
  | 'ban'
  | 'pardon';

export type RconCommandResult = {
  action: RconActionType;
  preview: string;
  output: string;
  success: boolean;
  timestamp: string;
};

export type RconPlayerFiles = {
  whitelistJson: string;
  opsJson: string;
  bannedPlayersJson: string;
  bannedIpsJson: string;
};

export type RconActionHistoryEntry = {
  id: string;
  timestamp: string;
  serverHost: string;
  actionType: RconActionType;
  target: string;
  result: 'success' | 'error';
  commandPreview: string;
  message: string;
};

export type RconOverview = {
  preflight: RconPreflight;
  players: PlayerListResult | null;
  files: RconPlayerFiles;
  history: RconActionHistoryEntry[];
};

export type RconSayRequest = { message: string };
export type RconPlayerRequest = { player: string; reason?: string };

export type IpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; details?: string };


export type ServerProfileType = 'vanilla' | 'paper' | 'fabric' | 'forge' | 'neoforge' | 'purpur' | 'spigot';
export type ProfileMode = 'legacy' | 'profile-wrapper' | 'partial' | 'unknown';

export type JavaCompatibility = {
  required: string;
  current: string;
  ok: boolean;
  warning: string;
};

export type CurrentInstallation = {
  checkedAt: string;
  path: string;
  mode: ProfileMode;
  activeProfileId: string;
  previousProfileId: string;
  core: MinecraftServerCore;
  minecraftVersion: string;
  javaVersion: string;
  javaCompatibility: JavaCompatibility;
  serviceStatus: string;
  serviceActive: boolean;
  worldName: string;
  pluginsPresent: boolean;
  modsPresent: boolean;
  datapacksPresent: boolean;
  lastSuccessfulStart: string;
  launchCommand: string;
  warnings: string[];
  raw: string;
};

export type VersionCatalogKind = 'vanilla' | 'paper' | 'fabric' | 'forge' | 'neoforge';

export type VersionCatalogItem = {
  id: string;
  label: string;
  type: 'release' | 'snapshot' | 'old_alpha' | 'old_beta' | 'stable' | 'experimental' | 'loader' | 'installer' | 'manual';
  stable: boolean;
  url?: string;
  sha1?: string;
  build?: number;
  loaderVersion?: string;
  installerVersion?: string;
  warning?: string;
};

export type VersionCatalog = {
  kind: VersionCatalogKind;
  selectedMinecraftVersion?: string;
  checkedAt: string;
  source: string;
  items: VersionCatalogItem[];
  builds?: VersionCatalogItem[];
  disabledReason?: string;
};

export type ProfileSummary = {
  id: string;
  type: ServerProfileType;
  minecraftVersion: string;
  loaderVersion: string;
  build: string;
  path: string;
  active: boolean;
  createdAt: string;
  source: string;
  runCommand: string;
  warnings: string[];
};

export type ProfileCreateRequest = {
  type: ServerProfileType;
  minecraftVersion: string;
  profileName: string;
  artifactUrl?: string;
  sha1?: string;
  paperBuild?: number;
  fabricLoaderVersion?: string;
  fabricInstallerVersion?: string;
  copyWorld: boolean;
  copySettings: boolean;
  copyLists: boolean;
  copyExtensions: boolean;
  acceptEula: boolean;
  allowSnapshots: boolean;
  allowExperimental: boolean;
};

export type ProfileCreateResult = {
  profile: ProfileSummary;
  artifactPath: string;
  artifactSha256: string;
  message: string;
  warnings: string[];
};

export type ProfilePreflight = {
  targetProfile: ProfileSummary;
  current: CurrentInstallation;
  allowed: boolean;
  backupRequired: boolean;
  stagedTestAvailable: boolean;
  blockedReason: string;
  warnings: string[];
};

export type ProfileSwitchResult = {
  timestamp: string;
  fromProfile: string;
  toProfile: string;
  backupPath: string;
  switched: boolean;
  verify: VerificationResult;
  message: string;
  warnings: string[];
};

export type RollbackProfileResult = {
  timestamp: string;
  fromProfile: string;
  toProfile: string;
  switched: boolean;
  verify: VerificationResult;
  message: string;
  warnings: string[];
};

export type MigrationHistoryEntry = {
  id: string;
  timestamp: string;
  fromProfile: string;
  toProfile: string;
  result: 'success' | 'warning' | 'failed';
  backupPath: string;
  logsSummary: string;
  rollbackAvailable: boolean;
};

export type ProfileAction =
  | 'profiles-detect'
  | 'profiles-list'
  | 'profiles-install-wrapper'
  | 'profile-prepare'
  | 'profile-set-meta'
  | 'profile-backup-current'
  | 'profile-preflight'
  | 'profile-switch'
  | 'profile-rollback'
  | 'profile-test'
  | 'profile-tail-log';

export type VersionManagerOverview = {
  current: CurrentInstallation;
  profiles: ProfileSummary[];
  history: MigrationHistoryEntry[];
};
