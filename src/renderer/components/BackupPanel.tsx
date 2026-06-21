import type { BackupEntry, BackupMode } from '../../main/types';

type Props = {
  backups: BackupEntry[];
  lastBackupPath: string;
  busy: boolean;
  onCreate: (mode: BackupMode) => void;
  onRefresh: () => void;
};

export default function BackupPanel({ backups, lastBackupPath, busy, onCreate, onRefresh }: Props) {
  return (
    <section className="card">
      <div className="card-title-row">
        <div>
          <p className="eyebrow">Бэкапы</p>
          <h2>Мир Minecraft</h2>
        </div>
        <div className="inline-actions">
          <button disabled={busy} onClick={onRefresh}>Список</button>
          <button className="primary" disabled={busy} onClick={() => onCreate('quick')}>Quick World Backup</button>
          <button disabled={busy} onClick={() => onCreate('full')}>Full Server Backup</button>
        </div>
      </div>
      <div className="notice safe">Restore и скачивание бэкапа на Windows намеренно не включены в этот этап. Папка backups исключается из архива.</div>
      {lastBackupPath && <div className="notice">Последний созданный backup: <code>{lastBackupPath}</code></div>}
      {backups.length === 0 ? (
        <p className="hint">Бэкапы ещё не загружены.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Дата</th>
                <th>Размер</th>
                <th>Файл</th>
                <th>Путь</th>
              </tr>
            </thead>
            <tbody>
              {backups.map((backup) => (
                <tr key={backup.path}>
                  <td>{backup.modified}</td>
                  <td>{backup.sizeText}</td>
                  <td>{backup.name}</td>
                  <td><code>{backup.path}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
