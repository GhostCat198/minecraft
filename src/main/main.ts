import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BackupMode, ConnectionConfig, ConnectRequest, ExtensionFileActionRequest, ExtensionKind, IpcResult, ProfileCreateRequest, PropertiesSaveRequest, RconPlayerRequest, RconSayRequest, UploadJarRequest, VersionCatalogKind } from './types.js';
import { readConfig, saveConfig } from './configStore.js';
import { SshClientManager } from './sshClient.js';
import { MinecraftApi } from './minecraftApi.js';
import { ExtensionsApi } from './extensionsApi.js';
import { VersionManagerApi } from './versionManagerApi.js';
import { RconApi } from './rconApi.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);

const ssh = new SshClientManager();
const minecraftApi = new MinecraftApi(ssh);
const extensionsApi = new ExtensionsApi(ssh);
const versionManagerApi = new VersionManagerApi(ssh);
let rconApi: RconApi;

function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data };
}

function fail(error: unknown): IpcResult<never> {
  const message = error instanceof Error ? error.message : String(error);
  return { ok: false, error: message, details: error instanceof Error ? error.stack : String(error) };
}

function appendRendererLog(message: string): void {
  try {
    const logDir = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(path.join(logDir, 'renderer.log'), `${new Date().toISOString()} ${message}\n`, 'utf8');
  } catch {
    // Logging must never break app startup.
  }
}

function rendererIndexPath(): string {
  return path.join(__dirname, '../renderer/index.html');
}

async function loadRenderer(win: BrowserWindow): Promise<void> {
  if (isDev) {
    await win.loadURL(process.env.VITE_DEV_SERVER_URL as string);
    win.webContents.openDevTools({ mode: 'detach' });
    return;
  }

  const indexPath = rendererIndexPath();
  appendRendererLog(`Loading renderer: ${indexPath}`);

  if (!fs.existsSync(indexPath)) {
    const message = `Renderer index.html not found: ${indexPath}`;
    appendRendererLog(message);
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<body style="background:#0e1712;color:#d9ffe4;font-family:Segoe UI;padding:32px"><h1>Minecraft Local Control</h1><p>${message}</p><p>Выполните: npm run build</p></body>`)}`);
    return;
  }

  await win.loadFile(indexPath);
}

async function createWindow(): Promise<void> {
  const preload = path.join(__dirname, 'preload.js');
  const win = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 1020,
    minHeight: 660,
    title: 'Minecraft Local Control',
    backgroundColor: '#0e1712',
    webPreferences: {
      preload,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    appendRendererLog(`did-fail-load ${errorCode} ${errorDescription} ${validatedURL}`);
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    appendRendererLog(`render-process-gone ${details.reason} exitCode=${details.exitCode}`);
  });

  win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    appendRendererLog(`console level=${level} ${sourceId}:${line} ${message}`);
  });

  if (process.env.MC_DEBUG_RENDERER === '1') {
    win.webContents.openDevTools({ mode: 'detach' });
  }

  try {
    await loadRenderer(win);
  } catch (error) {
    appendRendererLog(`loadRenderer failed: ${error instanceof Error ? error.stack : String(error)}`);
    const message = error instanceof Error ? error.message : String(error);
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<body style="background:#0e1712;color:#d9ffe4;font-family:Segoe UI;padding:32px"><h1>Renderer не загрузился</h1><p>${message}</p><p>Запустите run-debug.cmd и отправьте ошибку из консоли.</p></body>`)}`);
  }
}

app.whenReady().then(() => {
  rconApi = new RconApi(ssh, app.getPath('userData'));
  ipcMain.handle('config:get', () => ok(readConfig()));
  ipcMain.handle('config:save', (_event, config: ConnectionConfig) => {
    try {
      return ok(saveConfig(config));
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('ssh:connect', async (_event, request: ConnectRequest) => {
    try {
      const cleanConfig = saveConfig({
        host: request.host,
        port: request.port,
        username: request.username,
        minecraftPath: request.minecraftPath,
        serviceName: request.serviceName
      });
      await ssh.connect({ ...cleanConfig, password: request.password });
      const status = await minecraftApi.getStatus();
      return ok(status);
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('ssh:disconnect', () => {
    ssh.disconnect();
    return ok(true);
  });

  ipcMain.handle('ssh:diagnostics', async () => {
    try {
      return ok(await minecraftApi.diagnose());
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('minecraft:status', async () => {
    try {
      return ok(await minecraftApi.getStatus());
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('minecraft:control', async (_event, action: 'start' | 'stop' | 'restart') => {
    try {
      if (!['start', 'stop', 'restart'].includes(action)) {
        throw new Error('Недопустимое действие управления сервером.');
      }
      return ok(await minecraftApi.control(action));
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('minecraft:logs', async (_event, lines?: number) => {
    try {
      return ok(await minecraftApi.getLogs(lines));
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('minecraft:properties', async () => {
    try {
      return ok(await minecraftApi.getProperties());
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('minecraft:properties:save', async (_event, request: PropertiesSaveRequest) => {
    try {
      return ok(await minecraftApi.saveProperties(request));
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('minecraft:backup:create', async (_event, mode?: BackupMode) => {
    try {
      return ok(await minecraftApi.createBackup(mode));
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('minecraft:backup:list', async () => {
    try {
      return ok(await minecraftApi.listBackups());
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('extensions:overview', async () => {
    try {
      return ok(await extensionsApi.overview());
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('extensions:selectJar', async (event, kind: ExtensionKind) => {
    try {
      const window = BrowserWindow.fromWebContents(event.sender);
      const dialogOptions = {
        title: kind === 'plugin' ? 'Выберите plugin .jar' : 'Выберите mod .jar',
        properties: ['openFile'] as Array<'openFile'>,
        filters: [{ name: 'Minecraft JAR', extensions: ['jar'] }]
      };
      const selected = window
        ? await dialog.showOpenDialog(window, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions);
      if (selected.canceled || selected.filePaths.length === 0) {
        throw new Error('Файл не выбран.');
      }
      return ok(await extensionsApi.selectJar(kind, selected.filePaths[0]));
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('extensions:uploadJar', async (_event, request: UploadJarRequest) => {
    try {
      return ok(await extensionsApi.uploadJar(request));
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('extensions:fileAction', async (_event, action: 'disable' | 'enable' | 'delete', request: ExtensionFileActionRequest) => {
    try {
      if (!['disable', 'enable', 'delete'].includes(action)) throw new Error('Недопустимое действие с расширением.');
      return ok(await extensionsApi.fileAction(action, request));
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('extensions:verifyAfterRestart', async () => {
    try {
      return ok(await extensionsApi.verifyAfterRestart());
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('extensions:rollbackLast', async () => {
    try {
      return ok(await extensionsApi.rollbackLast());
    } catch (error) {
      return fail(error);
    }
  });



  ipcMain.handle('rcon:overview', async () => {
    try {
      return ok(await rconApi.overview());
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('rcon:preflight', async () => {
    try {
      return ok(await rconApi.preflight());
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('rcon:enable', async () => {
    try {
      return ok(await rconApi.enableRcon());
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('rcon:listPlayers', async () => {
    try {
      return ok(await rconApi.listPlayers());
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('rcon:say', async (_event, request: RconSayRequest) => {
    try {
      return ok(await rconApi.sendSay(request));
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('rcon:saveAll', async () => {
    try {
      return ok(await rconApi.saveAll());
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('rcon:whitelist', async (_event, action: 'on' | 'off' | 'list' | 'reload' | 'add' | 'remove', player?: string) => {
    try {
      if (!['on', 'off', 'list', 'reload', 'add', 'remove'].includes(action)) throw new Error('Недопустимое whitelist действие.');
      return ok(await rconApi.whitelist(action, player));
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('rcon:playerAction', async (_event, action: 'op' | 'deop' | 'kick' | 'ban' | 'pardon', request: RconPlayerRequest) => {
    try {
      if (!['op', 'deop', 'kick', 'ban', 'pardon'].includes(action)) throw new Error('Недопустимое действие игрока.');
      return ok(await rconApi.playerAction(action, request));
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('rcon:playerFiles', async () => {
    try {
      return ok(await rconApi.playerFiles());
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('rcon:history', () => {
    try {
      return ok(rconApi.history());
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('versions:overview', async () => {
    try {
      return ok(await versionManagerApi.overview());
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('versions:current', async () => {
    try {
      return ok(await versionManagerApi.getCurrentInstallation());
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('versions:catalog', async (_event, kind: VersionCatalogKind, selectedMinecraftVersion?: string, showSnapshots?: boolean, showExperimental?: boolean) => {
    try {
      return ok(await versionManagerApi.getCatalog(kind, selectedMinecraftVersion, Boolean(showSnapshots), Boolean(showExperimental)));
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('versions:installWrapper', async () => {
    try {
      return ok(await versionManagerApi.installWrapper());
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('versions:createProfile', async (_event, request: ProfileCreateRequest) => {
    try {
      return ok(await versionManagerApi.createProfile(request));
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('versions:preflightSwitch', async (_event, profileId: string) => {
    try {
      return ok(await versionManagerApi.preflightSwitch(profileId));
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('versions:switchProfile', async (_event, profileId: string) => {
    try {
      return ok(await versionManagerApi.switchProfile(profileId));
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('versions:rollbackProfile', async () => {
    try {
      return ok(await versionManagerApi.rollbackProfile());
    } catch (error) {
      return fail(error);
    }
  });

  void createWindow();
});

app.on('window-all-closed', () => {
  ssh.disconnect();
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) void createWindow();
});
