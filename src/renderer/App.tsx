import { useEffect, useMemo, useState } from 'react';
import StatusCard from './components/StatusCard';
import ControlButtons from './components/ControlButtons';
import LogsPanel from './components/LogsPanel';
import SettingsPanel from './components/SettingsPanel';
import BackupPanel from './components/BackupPanel';
import ConnectionSettings from './components/ConnectionSettings';
import ExtensionsPanel from './components/ExtensionsPanel';
import VersionManagerPanel from './components/VersionManagerPanel';
import RconPlayersPanel from './components/RconPlayersPanel';
import IndustrialDashboard from './components/IndustrialDashboard';
import type {
  BackupEntry,
  BackupMode,
  ConnectionConfig,
  ConnectionDiagnostics,
  ExtensionFileActionRequest,
  ExtensionKind,
  ExtensionOperation,
  ExtensionOverview,
  JarSelection,
  LogFilter,
  MinecraftStatus,
  PropertiesSaveResult,
  PropertyRow,
  RollbackResult,
  UploadConflictMode,
  VerificationResult,
  ProfileCreateRequest,
  ProfileCreateResult,
  ProfilePreflight,
  ProfileSwitchResult,
  RollbackProfileResult,
  VersionCatalog,
  VersionCatalogKind,
  VersionManagerOverview,
  PlayerListResult,
  RconActionHistoryEntry,
  RconCommandResult,
  RconEnableResult,
  RconOverview,
  RconPlayerFiles
} from '../main/types';

type Section = 'overview' | 'control' | 'logs' | 'settings' | 'backups' | 'extensions' | 'versions' | 'rcon' | 'connection' | 'files' | 'worlds' | 'network' | 'about';

const defaultConfig: ConnectionConfig = {
  host: '192.168.0.116',
  port: 22,
  username: 'iad',
  minecraftPath: '/home/iad/minecraft/server',
  serviceName: 'minecraft.service'
};

const menu: Array<{ id: Section; label: string; description: string; disabled?: boolean }> = [
  { id: 'overview', label: 'Дашборд', description: 'серверный хаб' },
  { id: 'logs', label: 'Консоль', description: 'latest.log' },
  { id: 'files', label: 'Файлы', description: 'позже', disabled: true },
  { id: 'rcon', label: 'Игроки', description: 'RCON ops' },
  { id: 'extensions', label: 'Плагины / Моды', description: 'jar guards' },
  { id: 'worlds', label: 'Миры', description: 'позже', disabled: true },
  { id: 'backups', label: 'Бэкапы', description: 'world/full' },
  { id: 'settings', label: 'Настройки', description: 'server.properties' },
  { id: 'control', label: 'RCON', description: 'service power' },
  { id: 'versions', label: 'Сеть', description: 'ядро / profiles' },
  { id: 'connection', label: 'Подключение', description: 'SSH QA' },
  { id: 'about', label: 'О приложении', description: 'v0.4.1', disabled: true }
];

function errorText(error: string): string {
  if (error.includes('/usr/local/bin/minecraftctl') || error.toLowerCase().includes('helper')) {
    return `${error}\n\nУстановите актуальный helper на Ubuntu:\ncd /path/to/project/scripts\nchmod +x install-ubuntu-helper.sh\nsudo ./install-ubuntu-helper.sh\nsudo -n /usr/local/bin/minecraftctl diagnostics`;
  }
  if (error.toLowerCase().includes('sudo')) {
    return `${error}\n\nПроверьте /etc/sudoers.d/minecraftctl-iad и команду: sudo visudo -c`;
  }
  return error;
}

export default function App() {
  const [section, setSection] = useState<Section>('connection');
  const [config, setConfig] = useState<ConnectionConfig>(defaultConfig);
  const [password, setPassword] = useState('');
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<MinecraftStatus | null>(null);
  const [diagnostics, setDiagnostics] = useState<ConnectionDiagnostics | null>(null);
  const [logs, setLogs] = useState('');
  const [logLines, setLogLines] = useState(300);
  const [properties, setProperties] = useState<PropertyRow[]>([]);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [extensionsOverview, setExtensionsOverview] = useState<ExtensionOverview | null>(null);
  const [selectedJar, setSelectedJar] = useState<JarSelection | null>(null);
  const [verifyResult, setVerifyResult] = useState<VerificationResult | null>(null);
  const [versionOverview, setVersionOverview] = useState<VersionManagerOverview | null>(null);
  const [versionCatalog, setVersionCatalog] = useState<VersionCatalog | null>(null);
  const [profileCreateResult, setProfileCreateResult] = useState<ProfileCreateResult | null>(null);
  const [profilePreflight, setProfilePreflight] = useState<ProfilePreflight | null>(null);
  const [profileSwitchResult, setProfileSwitchResult] = useState<ProfileSwitchResult | null>(null);
  const [profileRollbackResult, setProfileRollbackResult] = useState<RollbackProfileResult | null>(null);
  const [rconOverview, setRconOverview] = useState<RconOverview | null>(null);
  const [rconPlayers, setRconPlayers] = useState<PlayerListResult | null>(null);
  const [rconFiles, setRconFiles] = useState<RconPlayerFiles | null>(null);
  const [rconResult, setRconResult] = useState<RconCommandResult | null>(null);
  const [rconEnableResult, setRconEnableResult] = useState<RconEnableResult | null>(null);
  const [rconHistory, setRconHistory] = useState<RconActionHistoryEntry[]>([]);
  const [lastBackupPath, setLastBackupPath] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [details, setDetails] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  const [filter, setFilter] = useState<LogFilter>('ALL');
  const [autoRefresh, setAutoRefresh] = useState(false);

  const headerState = useMemo(() => {
    if (!connected) return { label: 'SSH не подключён', className: 'muted' };
    if (status?.runtimeState === 'online') return { label: 'Minecraft ONLINE', className: 'ok' };
    if (status?.runtimeState === 'starting') return { label: 'Minecraft STARTING', className: 'warn' };
    if (status?.runtimeState === 'failed') return { label: 'Minecraft FAILED', className: 'danger' };
    return { label: 'Minecraft OFFLINE', className: 'danger' };
  }, [connected, status]);

  useEffect(() => {
    void window.minecraftControl.getConfig().then((result) => {
      if (result.ok) setConfig(result.data);
    });
  }, []);

  useEffect(() => {
    if (!autoRefresh || !connected) return;
    const timer = window.setInterval(() => {
      void refreshLogs(false, logLines);
      void refreshStatus(false);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, connected, logLines]);

  async function run<T>(
    operation: () => Promise<{ ok: true; data: T } | { ok: false; error: string; details?: string }>,
    success?: (data: T) => void,
    successMessage?: string
  ) {
    setBusy(true);
    setError('');
    setMessage('');
    setDetails('');
    setShowDetails(false);
    try {
      const result = await operation();
      if (result.ok) {
        success?.(result.data);
        if (successMessage) setMessage(successMessage);
      } else {
        setError(errorText(result.error));
        setDetails(result.details ?? result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  async function connect() {
    await run(
      () => window.minecraftControl.connect({ ...config, password }),
      (data) => {
        setConnected(true);
        setStatus(data);
        setLogs(data.recentLogs);
        setSection('overview');
        void diagnose(false);
        void refreshExtensions(false);
        void refreshVersions(false);
        void refreshRcon(false);
      },
      'Подключение установлено.'
    );
  }

  async function disconnect() {
    await run(
      () => window.minecraftControl.disconnect(),
      () => {
        setConnected(false);
        setStatus(null);
        setDiagnostics(null);
        setLogs('');
        setProperties([]);
        setBackups([]);
        setExtensionsOverview(null);
        setSelectedJar(null);
        setVerifyResult(null);
        setVersionOverview(null);
        setVersionCatalog(null);
        setProfileCreateResult(null);
        setProfilePreflight(null);
        setProfileSwitchResult(null);
        setProfileRollbackResult(null);
        setRconOverview(null);
        setRconPlayers(null);
        setRconFiles(null);
        setRconResult(null);
        setRconEnableResult(null);
        setRconHistory([]);
        setPassword('');
      },
      'SSH отключён.'
    );
  }

  async function diagnose(showBusy = true) {
    if (showBusy) {
      await run(() => window.minecraftControl.getDiagnostics(), setDiagnostics, 'Диагностика SSH обновлена.');
      return;
    }
    const result = await window.minecraftControl.getDiagnostics();
    if (result.ok) setDiagnostics(result.data);
  }

  async function refreshStatus(showBusy = true) {
    if (showBusy) {
      await run(() => window.minecraftControl.getStatus(), setStatus, 'Статус обновлён.');
      return;
    }
    const result = await window.minecraftControl.getStatus();
    if (result.ok) setStatus(result.data);
  }

  async function refreshLogs(showBusy = true, lines = logLines) {
    if (showBusy) {
      await run(() => window.minecraftControl.getLogs(lines), setLogs, 'Логи обновлены.');
      return;
    }
    const result = await window.minecraftControl.getLogs(lines);
    if (result.ok) setLogs(result.data);
  }

  async function control(action: 'start' | 'stop' | 'restart') {
    const text = action === 'start'
      ? 'Запустить Minecraft сервер?'
      : action === 'stop'
        ? 'Остановить Minecraft-сервер? Игроки будут отключены.'
        : 'Перезапустить Minecraft-сервер? Игроки будут отключены.';

    if (!window.confirm(text)) return;

    await run(
      () => window.minecraftControl.control(action),
      (data) => {
        setStatus(data);
        setLogs(data.recentLogs);
      },
      action === 'start' ? 'Команда запуска выполнена.' : action === 'stop' ? 'Команда остановки выполнена.' : 'Команда перезапуска выполнена.'
    );
  }

  async function loadProperties() {
    await run(() => window.minecraftControl.getProperties(), setProperties, 'Настройки прочитаны.');
  }

  async function saveProperties(values: Record<string, string>) {
    const onlineModeChanged = properties.some((row) => row.key === 'online-mode' && row.value !== values['online-mode']);
    if (onlineModeChanged && !window.confirm('Изменить online-mode? Это влияет на безопасность сервера.')) return;
    if (!window.confirm('Сохранить изменения server.properties? Перед записью будет создан backup файла.')) return;

    await run<PropertiesSaveResult>(
      () => window.minecraftControl.saveProperties({ values }),
      (result) => {
        setMessage(result.changedKeys.length
          ? `Настройки сохранены. Backup: ${result.backupPath}. После изменений рекомендуется перезапуск.`
          : 'Изменений для сохранения нет.');
        void loadProperties();
      }
    );
  }

  async function createBackup(mode: BackupMode) {
    const text = mode === 'full'
      ? 'Создать полный backup сервера? Папка backups будет исключена, операция может занять время.'
      : 'Создать quick backup миров и основных config-файлов? Для полной консистентности лучше, чтобы игроков не было на сервере.';
    if (!window.confirm(text)) return;
    await run(
      () => window.minecraftControl.createBackup(mode),
      (path) => {
        setLastBackupPath(path);
        void listBackups(false);
      },
      'Бэкап создан.'
    );
  }

  async function listBackups(showBusy = true) {
    if (showBusy) {
      await run(() => window.minecraftControl.listBackups(), setBackups, 'Список бэкапов обновлён.');
      return;
    }
    const result = await window.minecraftControl.listBackups();
    if (result.ok) setBackups(result.data);
  }

  async function refreshExtensions(showBusy = true) {
    if (showBusy) {
      await run(() => window.minecraftControl.getExtensionsOverview(), setExtensionsOverview, 'Раздел расширений обновлён.');
      return;
    }
    const result = await window.minecraftControl.getExtensionsOverview();
    if (result.ok) setExtensionsOverview(result.data);
  }

  async function selectJar(kind: ExtensionKind) {
    await run(() => window.minecraftControl.selectJar(kind), setSelectedJar, 'Файл выбран. Проверьте target и SHA-256 перед upload.');
  }

  async function uploadJar(conflictMode: UploadConflictMode, newName?: string) {
    if (!selectedJar) return;
    const text = conflictMode === 'replace'
      ? 'Заменить существующий .jar с созданием backup? Restart не будет выполнен автоматически.'
      : 'Загрузить .jar на сервер? Restart не будет выполнен автоматически.';
    if (!window.confirm(text)) return;
    await run<ExtensionOperation>(
      () => window.minecraftControl.uploadJar({ token: selectedJar.token, conflictMode, newName }),
      () => {
        setSelectedJar(null);
        void refreshExtensions(false);
      },
      'Upload выполнен. Требуется restart по отдельной кнопке.'
    );
  }

  async function extensionFileAction(action: 'disable' | 'enable' | 'delete', kind: ExtensionKind, filename: string) {
    const payload: ExtensionFileActionRequest = { kind, filename };
    const text = action === 'delete'
      ? `Удалить ${filename}? Перед удалением будет создан backup.`
      : action === 'disable'
        ? `Отключить ${filename} через rename .jar → .jar.disabled?`
        : `Включить ${filename} обратно?`;
    if (!window.confirm(text)) return;
    await run<ExtensionOperation>(
      () => window.minecraftControl.extensionFileAction(action, payload),
      () => void refreshExtensions(false),
      'Операция выполнена. Требуется restart по отдельной кнопке.'
    );
  }

  async function verifyExtensions() {
    await run(() => window.minecraftControl.verifyAfterRestart(), setVerifyResult, 'Проверка логов выполнена.');
    void refreshExtensions(false);
  }

  async function rollbackExtensions() {
    if (!window.confirm('Выполнить rollback последней операции? Restart будет только по отдельной кнопке.')) return;
    await run<RollbackResult>(
      () => window.minecraftControl.rollbackLast(),
      () => void refreshExtensions(false),
      'Rollback выполнен. Проверьте список файлов и выполните restart отдельно.'
    );
  }


  async function refreshVersions(showBusy = true) {
    if (showBusy) {
      await run(() => window.minecraftControl.getVersionOverview(), setVersionOverview, 'Раздел версий обновлён.');
      return;
    }
    const result = await window.minecraftControl.getVersionOverview();
    if (result.ok) setVersionOverview(result.data);
  }

  async function loadVersionCatalog(kind: VersionCatalogKind, selectedVersion?: string, showSnapshots = false, showExperimental = false) {
    await run(() => window.minecraftControl.getVersionCatalog(kind, selectedVersion, showSnapshots, showExperimental), setVersionCatalog, 'Каталог версий загружен.');
  }

  async function installProfileWrapper() {
    if (!window.confirm('Подготовить profile wrapper? Будет создан backup minecraft.service, run-current.sh, current symlink и systemd drop-in. Текущий world не удаляется.')) return;
    await run(
      () => window.minecraftControl.installProfileWrapper(),
      () => void refreshVersions(false),
      'Profile wrapper подготовлен. Проверьте статус сервиса перед переключением профилей.'
    );
  }

  async function createServerProfile(request: ProfileCreateRequest) {
    if (!window.confirm('Создать staged profile? Текущий активный сервер не будет переключён. Артефакт будет скачан только с официального endpoint.')) return;
    await run<ProfileCreateResult>(
      () => window.minecraftControl.createServerProfile(request),
      (result) => {
        setProfileCreateResult(result);
        void refreshVersions(false);
        void refreshRcon(false);
      },
      'Профиль создан. Перед переключением выполните preflight.'
    );
  }

  async function preflightProfileSwitch(profileId: string) {
    await run(() => window.minecraftControl.preflightProfileSwitch(profileId), setProfilePreflight, 'Preflight проверки выполнены.');
  }

  async function switchServerProfile(profileId: string) {
    if (!window.confirm('Переключить активный профиль? Будет остановлен сервер, создан backup, выполнен staged test и только потом switch.')) return;
    await run<ProfileSwitchResult>(
      () => window.minecraftControl.switchServerProfile(profileId),
      (result) => {
        setProfileSwitchResult(result);
        void refreshVersions(false);
        void refreshRcon(false);
        void refreshStatus(false);
        void refreshLogs(false, 200);
      },
      'Switch профиля выполнен. Проверьте статус и логи.'
    );
  }

  async function rollbackServerProfile() {
    if (!window.confirm('Откатиться к previous profile? Сервис будет остановлен и запущен заново.')) return;
    await run<RollbackProfileResult>(
      () => window.minecraftControl.rollbackServerProfile(),
      (result) => {
        setProfileRollbackResult(result);
        void refreshVersions(false);
        void refreshRcon(false);
        void refreshStatus(false);
        void refreshLogs(false, 200);
      },
      'Rollback профиля выполнен. Проверьте статус и логи.'
    );
  }


  async function refreshRcon(showBusy = true) {
    if (showBusy) {
      await run(() => window.minecraftControl.getRconOverview(), (data) => {
        setRconOverview(data);
        setRconPlayers(data.players);
        setRconFiles(data.files);
        setRconHistory(data.history);
      }, 'RCON раздел обновлён.');
      return;
    }
    const result = await window.minecraftControl.getRconOverview();
    if (result.ok) {
      setRconOverview(result.data);
      setRconPlayers(result.data.players);
      setRconFiles(result.data.files);
      setRconHistory(result.data.history);
    }
  }

  async function enableRcon() {
    if (!window.confirm('Включить RCON? Будет создан backup server.properties, сгенерирован безопасный пароль и потребуется отдельный restart Minecraft.')) return;
    await run(
      () => window.minecraftControl.enableRcon(),
      (result) => {
        setRconEnableResult(result);
        void refreshRcon(false);
      },
      'RCON включён. Выполните restart Minecraft отдельной кнопкой.'
    );
  }

  async function listRconPlayers() {
    await run(() => window.minecraftControl.listRconPlayers(), setRconPlayers, 'Список игроков обновлён.');
    void refreshRcon(false);
  }

  async function rconSay(messageText: string) {
    await run(() => window.minecraftControl.sendRconSay({ message: messageText }), setRconResult, 'Сообщение отправлено.');
    void refreshRcon(false);
  }

  async function rconSaveAll() {
    await run(() => window.minecraftControl.rconSaveAll(), setRconResult, 'save-all выполнен.');
    void refreshRcon(false);
  }

  async function rconWhitelist(action: 'on' | 'off' | 'list' | 'reload' | 'add' | 'remove', playerName?: string) {
    if ((action === 'off' || action === 'remove') && !window.confirm(action === 'off' ? 'Выключить whitelist?' : `Удалить ${playerName} из whitelist?`)) return;
    await run(() => window.minecraftControl.rconWhitelist(action, playerName), setRconResult, 'Whitelist действие выполнено.');
    const filesResult = await window.minecraftControl.getRconPlayerFiles();
    if (filesResult.ok) setRconFiles(filesResult.data);
    void refreshRcon(false);
  }

  async function rconPlayerAction(action: 'op' | 'deop' | 'kick' | 'ban' | 'pardon', playerName: string, reason?: string) {
    const confirmText = action === 'op'
      ? `Выдать OP игроку ${playerName}? OP даёт административные права в игре.`
      : action === 'deop'
        ? `Снять OP у игрока ${playerName}?`
        : action === 'kick'
          ? `Кикнуть игрока ${playerName}?`
          : action === 'ban'
            ? `Забанить игрока ${playerName}?`
            : `Разбанить игрока ${playerName}?`;
    if (!window.confirm(confirmText)) return;
    await run(() => window.minecraftControl.rconPlayerAction(action, { player: playerName, reason }), setRconResult, 'RCON действие выполнено.');
    const filesResult = await window.minecraftControl.getRconPlayerFiles();
    if (filesResult.ok) setRconFiles(filesResult.data);
    void refreshRcon(false);
  }

  const content = (() => {
    switch (section) {
      case 'overview':
        return <IndustrialDashboard connected={connected} busy={busy} status={status} logs={logs} versionOverview={versionOverview} rconOverview={rconOverview} players={rconPlayers} onStart={() => void control('start')} onStop={() => void control('stop')} onRestart={() => void control('restart')} onRefresh={() => void refreshStatus()} onBackup={() => void createBackup('quick')} onWhitelist={() => setSection('rcon')} onRcon={() => setSection('rcon')} onLogs={() => setSection('logs')} />;
      case 'control':
        return <ControlButtons connected={connected} busy={busy} onStart={() => void control('start')} onStop={() => void control('stop')} onRestart={() => void control('restart')} onRefresh={() => void refreshStatus()} onBackup={() => void createBackup('quick')} />;
      case 'logs':
        return <LogsPanel logs={logs} filter={filter} autoRefresh={autoRefresh} busy={!connected || busy} lines={logLines} onLinesChange={setLogLines} onFilterChange={setFilter} onAutoRefreshChange={setAutoRefresh} onRefresh={() => void refreshLogs(true, logLines)} />;
      case 'settings':
        return <SettingsPanel properties={properties} busy={!connected || busy} onRefresh={() => void loadProperties()} onSave={(values) => void saveProperties(values)} />;
      case 'backups':
        return <BackupPanel backups={backups} lastBackupPath={lastBackupPath} busy={!connected || busy} onCreate={(mode) => void createBackup(mode)} onRefresh={() => void listBackups()} />;
      case 'extensions':
        return <ExtensionsPanel overview={extensionsOverview} selectedJar={selectedJar} verifyResult={verifyResult} busy={!connected || busy} onRefresh={() => void refreshExtensions()} onSelectJar={(kind) => void selectJar(kind)} onUploadJar={(mode, newName) => void uploadJar(mode, newName)} onFileAction={(action, kind, filename) => void extensionFileAction(action, kind, filename)} onRestart={() => void control('restart')} onVerify={() => void verifyExtensions()} onRollback={() => void rollbackExtensions()} />;
      case 'versions':
        return <VersionManagerPanel overview={versionOverview} catalog={versionCatalog} createResult={profileCreateResult} preflight={profilePreflight} switchResult={profileSwitchResult} rollbackResult={profileRollbackResult} busy={!connected || busy} onRefresh={() => void refreshVersions()} onLoadCatalog={(kind, selectedVersion, showSnapshots, showExperimental) => void loadVersionCatalog(kind, selectedVersion, showSnapshots, showExperimental)} onInstallWrapper={() => void installProfileWrapper()} onCreateProfile={(request) => void createServerProfile(request)} onPreflight={(profileId) => void preflightProfileSwitch(profileId)} onSwitch={(profileId) => void switchServerProfile(profileId)} onRollback={() => void rollbackServerProfile()} />;
      case 'rcon':
        return <RconPlayersPanel overview={rconOverview} players={rconPlayers} files={rconFiles} commandResult={rconResult} enableResult={rconEnableResult} history={rconHistory} busy={!connected || busy} onRefresh={() => void refreshRcon()} onEnable={() => void enableRcon()} onRestart={() => void control('restart')} onListPlayers={() => void listRconPlayers()} onSay={(value) => void rconSay(value)} onSaveAll={() => void rconSaveAll()} onWhitelist={(action, playerName) => void rconWhitelist(action, playerName)} onPlayerAction={(action, playerName, reason) => void rconPlayerAction(action, playerName, reason)} />;
      case 'connection':
        return <ConnectionSettings config={config} password={password} connected={connected} busy={busy} diagnostics={diagnostics} onConfigChange={setConfig} onPasswordChange={setPassword} onConnect={() => void connect()} onDisconnect={() => void disconnect()} onDiagnose={() => void diagnose()} />;
      case 'files':
      case 'worlds':
      case 'network':
      case 'about':
        return (
          <section className="card industrial-panel empty-feature">
            <p className="eyebrow">SAFE DISABLED</p>
            <h2>{menu.find((item) => item.id === section)?.label}</h2>
            <p className="hint">Раздел показан в navigation shell для render-lock, но функциональность не добавляется в v0.4.1. Это честно disabled, без fake-buttons и без новых серверных действий.</p>
          </section>
        );
      default:
        return null;
    }
  })();

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon"><span>MC</span></div>
          <div>
            <strong>Minecraft</strong>
            <span>Industrial Control</span>
          </div>
        </div>
        <nav>
          {menu.map((item) => (
            <button key={item.id} disabled={item.disabled} className={section === item.id ? 'nav-item active' : item.disabled ? 'nav-item disabled' : 'nav-item'} onClick={() => !item.disabled && setSection(item.id)} title={item.disabled ? 'Раздел будет перенесён на этот shell в следующем render-lock этапе.' : item.description}>
              <strong>{item.label}</strong>
              <span>{item.description}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-server-card">
          <span className="server-card-label">SERVER LINK</span>
          <strong>{config.host}</strong>
          <span className={`mini-status ${connected ? 'ok' : 'muted'}`}>{connected ? 'SSH CONNECTED' : 'DISCONNECTED'}</span>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div>
            <p className="eyebrow">INDUSTRIAL MINECRAFT CONTROL</p>
            <h1>{menu.find((item) => item.id === section)?.label ?? 'Обзор'}</h1>
          </div>
          <div className="topbar-status">
            <span>{config.host}:25565</span>
            <span className={`pill ${headerState.className}`}>{headerState.label}</span>
          </div>
        </header>

        {(message || error) && (
          <div className={error ? 'banner error' : 'banner success'}>
            <pre>{error || message}</pre>
            {details && <button onClick={() => setShowDetails((value) => !value)}>{showDetails ? 'Скрыть' : 'Подробности'}</button>}
            <button onClick={() => { setError(''); setMessage(''); setDetails(''); }}>×</button>
            {showDetails && details && <pre className="details-output">{details}</pre>}
          </div>
        )}

        {content}
      </main>
    </div>
  );
}
