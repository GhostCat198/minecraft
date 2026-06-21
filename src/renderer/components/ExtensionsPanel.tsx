import { useMemo, useState } from 'react';
import type { ExtensionItem, ExtensionKind, ExtensionOverview, JarSelection, UploadConflictMode, VerificationResult } from '../../main/types';

type Props = {
  overview: ExtensionOverview | null;
  selectedJar: JarSelection | null;
  verifyResult: VerificationResult | null;
  busy: boolean;
  onRefresh: () => void;
  onSelectJar: (kind: ExtensionKind) => void;
  onUploadJar: (mode: UploadConflictMode, newName?: string) => void;
  onFileAction: (action: 'disable' | 'enable' | 'delete', kind: ExtensionKind, filename: string) => void;
  onRestart: () => void;
  onVerify: () => void;
  onRollback: () => void;
};

type Tab = 'overview' | 'plugins' | 'mods' | 'history' | 'errors';

const tabs: Array<{ id: Tab; label: string }> = [
  { id: 'overview', label: 'Обзор' },
  { id: 'plugins', label: 'Плагины' },
  { id: 'mods', label: 'Моды' },
  { id: 'history', label: 'История операций' },
  { id: 'errors', label: 'Логи ошибок' }
];

function supportText(kind: ExtensionKind, overview: ExtensionOverview | null): string {
  const core = overview?.core.core ?? 'unknown';
  if (kind === 'plugin') {
    if (overview?.core.pluginsSupported) return 'Плагины доступны для Paper/Purpur/Spigot.';
    if (core === 'vanilla') return 'Текущий сервер Vanilla. Плагины недоступны. Нужна отдельная миграция на Paper/Purpur/Spigot.';
    return 'Плагины отключены: текущий core не относится к Paper/Purpur/Spigot или не определён.';
  }
  if (overview?.core.modsSupported) return 'Моды доступны для Fabric/Forge/NeoForge.';
  if (core === 'vanilla') return 'Текущий сервер Vanilla. Моды недоступны. Нужна отдельная миграция на Fabric/Forge/NeoForge.';
  return 'Моды отключены: текущий core не относится к Fabric/Forge/NeoForge или не определён.';
}

function ExtensionTable({ items, kind, disabled, onFileAction }: {
  items: ExtensionItem[];
  kind: ExtensionKind;
  disabled: boolean;
  onFileAction: Props['onFileAction'];
}) {
  if (items.length === 0) return <p className="hint">Файлы не найдены или папка ещё пуста.</p>;

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Файл</th>
            <th>Статус</th>
            <th>Размер</th>
            <th>Дата</th>
            <th>SHA-256</th>
            <th>Действия</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={`${kind}-${item.path}`}>
              <td><strong>{item.name}</strong><br /><code>{item.path}</code></td>
              <td><span className={item.status === 'enabled' ? 'pill ok' : 'pill muted'}>{item.status === 'enabled' ? 'enabled' : 'disabled'}</span></td>
              <td>{item.sizeText}</td>
              <td>{item.modified}</td>
              <td><code className="hash-code">{item.sha256}</code></td>
              <td>
                <div className="table-actions">
                  {item.status === 'enabled' ? (
                    <button disabled={disabled} onClick={() => onFileAction('disable', kind, item.name)}>Отключить</button>
                  ) : (
                    <button disabled={disabled} onClick={() => onFileAction('enable', kind, item.name)}>Включить</button>
                  )}
                  <button className="danger" disabled={disabled} onClick={() => onFileAction('delete', kind, item.name)}>Удалить</button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ExtensionsPanel({ overview, selectedJar, verifyResult, busy, onRefresh, onSelectJar, onUploadJar, onFileAction, onRestart, onVerify, onRollback }: Props) {
  const [tab, setTab] = useState<Tab>('overview');
  const [uploadName, setUploadName] = useState('');

  const core = overview?.core;
  const pluginDisabled = busy || !overview?.core.pluginsSupported;
  const modDisabled = busy || !overview?.core.modsSupported;
  const activeErrors = useMemo(() => verifyResult?.logExcerpt || overview?.lastOperation?.verifyResult?.logExcerpt || '', [overview, verifyResult]);

  return (
    <div className="page-stack">
      <section className="card">
        <div className="card-title-row">
          <div>
            <p className="eyebrow">v0.2 Foundation</p>
            <h2>Расширения: плагины и моды</h2>
          </div>
          <div className="inline-actions">
            {overview?.restartRequired && <span className="pill warn">restart required</span>}
            <button disabled={busy} onClick={onRefresh}>Обновить</button>
          </div>
        </div>

        <div className="toolbar-line">
          {tabs.map((item) => (
            <button key={item.id} className={tab === item.id ? 'active small' : 'small'} onClick={() => setTab(item.id)}>{item.label}</button>
          ))}
        </div>

        {core?.warning && <div className="notice warn">{core.warning}</div>}
        <div className="notice safe">Нет произвольной консоли Linux, нет marketplace, нет автоматической смены server core. Upload разрешён только для .jar в plugins/mods и только если текущий loader это поддерживает.</div>
      </section>

      {tab === 'overview' && (
        <section className="card">
          <div className="card-title-row">
            <div>
              <p className="eyebrow">Loader/Core Detection</p>
              <h2>Тип сервера и совместимость</h2>
            </div>
            <span className="pill ok">{core?.core ?? 'unknown'}</span>
          </div>
          <div className="status-grid">
            <div><span>Core</span><strong>{core?.core ?? 'unknown'}</strong></div>
            <div><span>Minecraft version</span><strong>{core?.minecraftVersion ?? 'Не определено'}</strong></div>
            <div><span>Java version</span><strong>{core?.javaVersion ?? 'Не определено'}</strong></div>
            <div><span>Supported extensions</span><strong>{core?.supportedExtensions ?? 'none'}</strong></div>
            <div><span>Plugins</span><strong className={core?.pluginsSupported ? 'text-ok' : 'text-warn'}>{core?.pluginsSupported ? 'yes' : 'no'}</strong></div>
            <div><span>Mods</span><strong className={core?.modsSupported ? 'text-ok' : 'text-warn'}>{core?.modsSupported ? 'yes' : 'no'}</strong></div>
            <div className="wide"><span>Server path</span><strong>{core?.serverPath ?? '-'}</strong></div>
            <div className="wide"><span>Launch command</span><pre className="inline-pre">{core?.launchCommand ?? '-'}</pre></div>
          </div>
        </section>
      )}

      {tab === 'plugins' && (
        <section className="card">
          <div className="card-title-row">
            <div>
              <p className="eyebrow">Paper / Purpur / Spigot</p>
              <h2>Plugins Manager</h2>
            </div>
            <button className="primary" disabled={pluginDisabled} onClick={() => onSelectJar('plugin')}>Upload plugin .jar</button>
          </div>
          <div className={overview?.core.pluginsSupported ? 'notice safe' : 'notice warn'}>{supportText('plugin', overview)}</div>
          <ExtensionTable items={overview?.plugins ?? []} kind="plugin" disabled={pluginDisabled} onFileAction={onFileAction} />
        </section>
      )}

      {tab === 'mods' && (
        <section className="card">
          <div className="card-title-row">
            <div>
              <p className="eyebrow">Fabric / Forge / NeoForge</p>
              <h2>Mods Manager</h2>
            </div>
            <button className="primary" disabled={modDisabled} onClick={() => onSelectJar('mod')}>Upload mod .jar</button>
          </div>
          <div className={overview?.core.modsSupported ? 'notice safe' : 'notice warn'}>{supportText('mod', overview)}</div>
          <div className="notice warn">Моды часто требуют такой же modpack у игроков. Если клиент не совпадает с сервером, игрок не сможет зайти.</div>
          <ExtensionTable items={overview?.mods ?? []} kind="mod" disabled={modDisabled} onFileAction={onFileAction} />
        </section>
      )}

      {selectedJar && (tab === 'plugins' || tab === 'mods') && (
        <section className="card selected-upload-card">
          <div className="card-title-row">
            <div>
              <p className="eyebrow">Safe Upload Flow</p>
              <h2>Выбран файл: {selectedJar.filename}</h2>
            </div>
            <span className={selectedJar.exists ? 'pill warn' : 'pill ok'}>{selectedJar.exists ? 'conflict' : 'ready'}</span>
          </div>
          <div className="status-grid">
            <div><span>Тип</span><strong>{selectedJar.kind}</strong></div>
            <div><span>Размер</span><strong>{selectedJar.sizeText}</strong></div>
            <div><span>Target directory</span><strong>{selectedJar.targetDirectory}</strong></div>
            <div className="wide"><span>SHA-256</span><code className="hash-code">{selectedJar.sha256}</code></div>
          </div>
          {selectedJar.warning && <div className="notice warn">{selectedJar.warning}</div>}
          {selectedJar.exists && (
            <label className="rename-row">
              <span>Upload as new name</span>
              <input value={uploadName || selectedJar.suggestedName} onChange={(event) => setUploadName(event.target.value)} />
            </label>
          )}
          <div className="inline-actions">
            {!selectedJar.exists && <button className="primary" disabled={busy} onClick={() => onUploadJar('replace')}>Загрузить</button>}
            {selectedJar.exists && <button className="warning" disabled={busy} onClick={() => onUploadJar('replace')}>Replace with backup</button>}
            {selectedJar.exists && <button disabled={busy} onClick={() => onUploadJar('rename', uploadName || selectedJar.suggestedName)}>Upload as new name</button>}
          </div>
        </section>
      )}

      {tab === 'history' && (
        <section className="card">
          <div className="card-title-row">
            <div>
              <p className="eyebrow">Операции</p>
              <h2>История операций</h2>
            </div>
            <div className="inline-actions">
              <button disabled={busy || !overview?.lastOperation} onClick={onRollback}>Rollback last operation</button>
              <button className="warning" disabled={busy || !overview?.restartRequired} onClick={onRestart}>Restart Minecraft</button>
              <button disabled={busy} onClick={onVerify}>Verify logs</button>
            </div>
          </div>
          {(overview?.operations.length ?? 0) === 0 ? <p className="hint">Операций пока нет.</p> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Время</th><th>Операция</th><th>Файл</th><th>Результат</th><th>Backup</th><th>Сообщение</th></tr></thead>
                <tbody>
                  {overview?.operations.map((op) => (
                    <tr key={op.id}>
                      <td>{op.timestamp}</td>
                      <td>{op.operation}</td>
                      <td>{op.kind}: <strong>{op.file}</strong></td>
                      <td><span className={op.result === 'success' ? 'pill ok' : op.result === 'warning' ? 'pill warn' : 'pill danger'}>{op.result}</span></td>
                      <td><code>{op.backupPath || '-'}</code></td>
                      <td>{op.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'errors' && (
        <section className="card logs-card">
          <div className="card-title-row">
            <div>
              <p className="eyebrow">Restart + Verification</p>
              <h2>Логи ошибок загрузки</h2>
            </div>
            <button disabled={busy} onClick={onVerify}>Проверить последние логи</button>
          </div>
          {verifyResult && <div className={verifyResult.state === 'ok' ? 'notice safe' : 'notice warn'}>Статус проверки: {verifyResult.state}. Найденные паттерны: {verifyResult.patterns.join(', ') || 'нет'}.</div>}
          <pre className="log-output">{activeErrors || 'Проверка ещё не запускалась или ошибок не найдено.'}</pre>
        </section>
      )}
    </div>
  );
}
