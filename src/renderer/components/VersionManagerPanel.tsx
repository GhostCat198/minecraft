import { useMemo, useState } from 'react';
import type {
  ProfileCreateRequest,
  ProfileCreateResult,
  ProfilePreflight,
  ProfileSwitchResult,
  RollbackProfileResult,
  ServerProfileType,
  VersionCatalog,
  VersionCatalogKind,
  VersionCatalogItem,
  VersionManagerOverview
} from '../../main/types';

type Tab = 'current' | 'catalog' | 'create' | 'switch' | 'history' | 'rollback';

type Props = {
  overview: VersionManagerOverview | null;
  catalog: VersionCatalog | null;
  createResult: ProfileCreateResult | null;
  preflight: ProfilePreflight | null;
  switchResult: ProfileSwitchResult | null;
  rollbackResult: RollbackProfileResult | null;
  busy: boolean;
  onRefresh: () => void;
  onLoadCatalog: (kind: VersionCatalogKind, selectedVersion?: string, showSnapshots?: boolean, showExperimental?: boolean) => void;
  onInstallWrapper: () => void;
  onCreateProfile: (request: ProfileCreateRequest) => void;
  onPreflight: (profileId: string) => void;
  onSwitch: (profileId: string) => void;
  onRollback: () => void;
};

const tabs: Array<{ id: Tab; label: string }> = [
  { id: 'current', label: 'Текущий сервер' },
  { id: 'catalog', label: 'Доступные версии' },
  { id: 'create', label: 'Создать профиль' },
  { id: 'switch', label: 'Переключение' },
  { id: 'history', label: 'История миграций' },
  { id: 'rollback', label: 'Откат' }
];

function profileTypeLabel(type: string): string {
  const labels: Record<string, string> = {
    vanilla: 'Vanilla',
    paper: 'Paper',
    fabric: 'Fabric',
    forge: 'Forge',
    neoforge: 'NeoForge',
    purpur: 'Purpur',
    spigot: 'Spigot'
  };
  return labels[type] ?? type;
}

function catalogKindOptions(): Array<{ id: VersionCatalogKind; label: string }> {
  return [
    { id: 'vanilla', label: 'Vanilla' },
    { id: 'paper', label: 'Paper' },
    { id: 'fabric', label: 'Fabric' },
    { id: 'forge', label: 'Forge disabled' },
    { id: 'neoforge', label: 'NeoForge disabled' }
  ];
}

function bestBuild(catalog: VersionCatalog | null): VersionCatalogItem | undefined {
  return catalog?.builds?.find((item) => item.stable) ?? catalog?.builds?.[0];
}

export default function VersionManagerPanel({ overview, catalog, createResult, preflight, switchResult, rollbackResult, busy, onRefresh, onLoadCatalog, onInstallWrapper, onCreateProfile, onPreflight, onSwitch, onRollback }: Props) {
  const [tab, setTab] = useState<Tab>('current');
  const [kind, setKind] = useState<VersionCatalogKind>('vanilla');
  const [selectedVersion, setSelectedVersion] = useState('');
  const [selectedBuild, setSelectedBuild] = useState('');
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [showExperimental, setShowExperimental] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [copyWorld, setCopyWorld] = useState(true);
  const [copySettings, setCopySettings] = useState(true);
  const [copyLists, setCopyLists] = useState(true);
  const [copyExtensions, setCopyExtensions] = useState(false);
  const [acceptEula, setAcceptEula] = useState(false);
  const [targetProfileId, setTargetProfileId] = useState('');

  const current = overview?.current;
  const profiles = overview?.profiles ?? [];
  const activeProfile = profiles.find((item) => item.active);
  const selectedCatalogItem = useMemo(() => catalog?.items.find((item) => item.id === selectedVersion), [catalog, selectedVersion]);
  const selectedPaperBuild = useMemo(() => catalog?.builds?.find((item) => item.id === selectedBuild) ?? bestBuild(catalog), [catalog, selectedBuild]);
  const canCreate = kind === 'vanilla' || kind === 'paper';

  function loadCatalog(nextKind = kind, version = selectedVersion) {
    onLoadCatalog(nextKind, version || undefined, showSnapshots, showExperimental);
  }

  function createProfile() {
    const type = kind as ServerProfileType;
    const build = kind === 'paper' ? selectedPaperBuild : undefined;
    onCreateProfile({
      type,
      minecraftVersion: selectedVersion,
      profileName,
      artifactUrl: kind === 'vanilla' ? selectedCatalogItem?.url : build?.url,
      sha1: kind === 'vanilla' ? selectedCatalogItem?.sha1 : build?.sha1,
      paperBuild: kind === 'paper' ? build?.build : undefined,
      copyWorld,
      copySettings,
      copyLists,
      copyExtensions,
      acceptEula,
      allowSnapshots: showSnapshots,
      allowExperimental: showExperimental
    });
  }

  return (
    <div className="page-stack">
      <section className="card">
        <div className="card-title-row">
          <div>
            <p className="eyebrow">v0.3 Safe Migration Profiles</p>
            <h2>Версии и ядро</h2>
          </div>
          <div className="inline-actions">
            <span className={current?.mode === 'profile-wrapper' ? 'pill ok' : 'pill warn'}>{current?.mode ?? 'unknown'}</span>
            <button disabled={busy} onClick={onRefresh}>Обновить</button>
          </div>
        </div>
        <div className="toolbar-line">
          {tabs.map((item) => <button key={item.id} className={tab === item.id ? 'active small' : 'small'} onClick={() => setTab(item.id)}>{item.label}</button>)}
        </div>
        <div className="notice safe">Без произвольных shell-команд: только official endpoints Mojang/Paper/Fabric, staged profile, backup, preflight, switch и rollback через whitelist helper.</div>
        {current?.warnings.map((warning) => <div className="notice warn" key={warning}>{warning}</div>)}
      </section>

      {tab === 'current' && (
        <section className="card">
          <div className="card-title-row">
            <div>
              <p className="eyebrow">Detect Current Installation</p>
              <h2>Текущий сервер</h2>
            </div>
            <button className="warning" disabled={busy || current?.mode === 'profile-wrapper'} onClick={onInstallWrapper}>Подготовить profile wrapper</button>
          </div>
          <div className="status-grid">
            <div><span>Тип</span><strong>{current?.core ?? 'unknown'}</strong></div>
            <div><span>Версия</span><strong>{current?.minecraftVersion ?? 'Не определено'}</strong></div>
            <div><span>Java</span><strong>{current?.javaVersion ?? '-'}</strong></div>
            <div><span>Java gate</span><strong className={current?.javaCompatibility.ok ? 'text-ok' : 'text-warn'}>{current?.javaCompatibility.required ?? '-'}</strong></div>
            <div><span>Mode</span><strong>{current?.mode ?? 'unknown'}</strong></div>
            <div><span>Active profile</span><strong>{activeProfile?.id ?? current?.activeProfileId ?? 'legacy-server'}</strong></div>
            <div><span>Previous</span><strong>{current?.previousProfileId || '-'}</strong></div>
            <div><span>Service</span><strong>{current?.serviceActive ? 'active' : 'not active'}</strong></div>
            <div className="wide"><span>Путь</span><strong>{current?.path ?? '-'}</strong></div>
            <div className="wide"><span>Launch command</span><pre className="inline-pre">{current?.launchCommand ?? '-'}</pre></div>
          </div>
          <div className="notice warn">Кнопка wrapper меняет systemd drop-in только после подтверждения. Перед этим helper делает backup текущего service файла.</div>
        </section>
      )}

      {tab === 'catalog' && (
        <section className="card">
          <div className="card-title-row">
            <div>
              <p className="eyebrow">Version Catalog</p>
              <h2>Официальные каталоги</h2>
            </div>
            <button disabled={busy} onClick={() => loadCatalog()}>Загрузить каталог</button>
          </div>
          <div className="form-grid">
            <label><span>Тип сервера</span><select value={kind} onChange={(event) => { const next = event.target.value as VersionCatalogKind; setKind(next); setSelectedVersion(''); setSelectedBuild(''); onLoadCatalog(next, undefined, showSnapshots, showExperimental); }}>{catalogKindOptions().map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
            <label><span>Minecraft version</span><select value={selectedVersion} onChange={(event) => { setSelectedVersion(event.target.value); setSelectedBuild(''); loadCatalog(kind, event.target.value); }}><option value="">Выберите версию</option>{catalog?.items.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
            <label className="toggle"><input type="checkbox" checked={showSnapshots} onChange={(event) => setShowSnapshots(event.target.checked)} /> Показывать snapshots/old versions</label>
            <label className="toggle"><input type="checkbox" checked={showExperimental} onChange={(event) => setShowExperimental(event.target.checked)} /> Показывать experimental builds</label>
          </div>
          {catalog?.disabledReason && <div className="notice warn">{catalog.disabledReason}</div>}
          {catalog?.source && <p className="hint">Источник: <code>{catalog.source}</code></p>}
          {catalog?.builds && catalog.builds.length > 0 && (
            <label className="rename-row"><span>Paper build / Fabric loader</span><select value={selectedBuild || bestBuild(catalog)?.id || ''} onChange={(event) => setSelectedBuild(event.target.value)}>{catalog.builds.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          )}
          <div className="table-wrap">
            <table>
              <thead><tr><th>ID</th><th>Тип</th><th>Stable</th><th>Warning</th></tr></thead>
              <tbody>{(catalog?.items ?? []).slice(0, 80).map((item) => <tr key={item.id}><td><strong>{item.label}</strong></td><td>{item.type}</td><td>{item.stable ? 'yes' : 'no'}</td><td>{item.warning ?? '-'}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'create' && (
        <section className="card">
          <div className="card-title-row">
            <div>
              <p className="eyebrow">Create New Profile</p>
              <h2>Создать staged profile</h2>
            </div>
            <button className="primary" disabled={busy || !canCreate || !selectedVersion || (kind === 'paper' && !selectedPaperBuild) || !acceptEula} onClick={createProfile}>Создать профиль</button>
          </div>
          {!canCreate && <div className="notice warn">В v0.3 автоматическое создание включено только для Vanilla и Paper. Fabric/Forge/NeoForge отключены до отдельного безопасного этапа.</div>}
          <div className="form-grid">
            <label><span>Profile name</span><input value={profileName} onChange={(event) => setProfileName(event.target.value)} placeholder={`${kind}-${selectedVersion || 'version'}`} /></label>
            <label><span>Selected type/version</span><input disabled value={`${profileTypeLabel(kind)} ${selectedVersion || 'версия не выбрана'} ${kind === 'paper' ? selectedPaperBuild?.label ?? '' : ''}`} /></label>
            <label className="toggle"><input type="checkbox" checked={copyWorld} onChange={(event) => setCopyWorld(event.target.checked)} /> Copy world from current</label>
            <label className="toggle"><input type="checkbox" checked={copySettings} onChange={(event) => setCopySettings(event.target.checked)} /> Copy server.properties</label>
            <label className="toggle"><input type="checkbox" checked={copyLists} onChange={(event) => setCopyLists(event.target.checked)} /> Copy whitelist/ops/bans</label>
            <label className="toggle"><input type="checkbox" checked={copyExtensions} onChange={(event) => setCopyExtensions(event.target.checked)} /> Copy plugins/mods вручную подтверждаю совместимость</label>
            <label className="toggle"><input type="checkbox" checked={acceptEula} onChange={(event) => setAcceptEula(event.target.checked)} /> Я подтверждаю EULA для нового профиля</label>
          </div>
          {createResult && <div className="notice safe">{createResult.message}<br />Artifact: <code>{createResult.artifactPath}</code><br />SHA-256: <code>{createResult.artifactSha256}</code></div>}
        </section>
      )}

      {tab === 'switch' && (
        <section className="card">
          <div className="card-title-row">
            <div>
              <p className="eyebrow">Switch Active Profile</p>
              <h2>Preflight → Backup → Test → Switch</h2>
            </div>
            <div className="inline-actions"><button disabled={busy || !targetProfileId} onClick={() => onPreflight(targetProfileId)}>Preflight</button><button className="warning" disabled={busy || !preflight?.allowed || !targetProfileId} onClick={() => onSwitch(targetProfileId)}>Switch profile</button></div>
          </div>
          <label className="rename-row"><span>Target profile</span><select value={targetProfileId} onChange={(event) => setTargetProfileId(event.target.value)}><option value="">Выберите профиль</option>{profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.id} — {profile.type} {profile.minecraftVersion}{profile.active ? ' (active)' : ''}</option>)}</select></label>
          {preflight && <div className={preflight.allowed ? 'notice safe' : 'notice warn'}>{preflight.allowed ? 'Preflight OK. Будет создан backup, выполнен staged test, затем switch.' : `Switch заблокирован: ${preflight.blockedReason}`} {preflight.warnings.join(' ')}</div>}
          {switchResult && <div className={switchResult.verify.state === 'ok' ? 'notice safe' : 'notice warn'}>{switchResult.message}<br />Backup: <code>{switchResult.backupPath}</code><br />Verify: {switchResult.verify.state}</div>}
        </section>
      )}

      {tab === 'history' && (
        <section className="card">
          <p className="eyebrow">Migration History</p>
          <h2>История миграций</h2>
          {(overview?.history.length ?? 0) === 0 ? <p className="hint">Истории пока нет в текущей сессии приложения.</p> : <div className="table-wrap"><table><thead><tr><th>Время</th><th>From</th><th>To</th><th>Result</th><th>Backup</th><th>Rollback</th></tr></thead><tbody>{overview?.history.map((item) => <tr key={item.id}><td>{item.timestamp}</td><td>{item.fromProfile}</td><td>{item.toProfile}</td><td>{item.result}</td><td><code>{item.backupPath || '-'}</code></td><td>{item.rollbackAvailable ? 'yes' : 'no'}</td></tr>)}</tbody></table></div>}
        </section>
      )}

      {tab === 'rollback' && (
        <section className="card logs-card">
          <div className="card-title-row">
            <div>
              <p className="eyebrow">Rollback</p>
              <h2>Откат к предыдущему профилю</h2>
            </div>
            <button className="danger" disabled={busy || !current?.previousProfileId} onClick={onRollback}>Откатиться</button>
          </div>
          <div className="notice warn">Rollback остановит сервис, переключит symlink/current-profile на previous-profile и запустит сервис. Новый профиль не удаляется автоматически.</div>
          {rollbackResult && <div className={rollbackResult.verify.state === 'ok' ? 'notice safe' : 'notice warn'}>{rollbackResult.message}<br />Verify: {rollbackResult.verify.state}</div>}
          <pre className="log-output small-log">{rollbackResult?.verify.logExcerpt || 'После отката здесь появится verify log.'}</pre>
        </section>
      )}
    </div>
  );
}
