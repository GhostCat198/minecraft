import { useEffect, useMemo, useState } from 'react';
import type { PropertyRow } from '../../main/types';

type Props = {
  properties: PropertyRow[];
  busy: boolean;
  onRefresh: () => void;
  onSave: (values: Record<string, string>) => void;
};

function validate(row: PropertyRow, value: string): string {
  const trimmed = value.trim();
  if (row.kind === 'boolean') {
    return ['true', 'false'].includes(trimmed) ? '' : 'Допустимо только true/false';
  }
  if (row.kind === 'number' || row.kind === 'readonly-number') {
    if (!/^\d+$/.test(trimmed)) return 'Требуется число';
    const number = Number(trimmed);
    if (typeof row.min === 'number' && number < row.min) return `Минимум ${row.min}`;
    if (typeof row.max === 'number' && number > row.max) return `Максимум ${row.max}`;
  }
  if (row.kind === 'string' && trimmed.length > 160) return 'Слишком длинное значение';
  return '';
}

export default function SettingsPanel({ properties, busy, onRefresh, onSave }: Props) {
  const [draft, setDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    const next: Record<string, string> = {};
    properties.forEach((row) => {
      next[row.key] = row.value;
    });
    setDraft(next);
  }, [properties]);

  const changed = useMemo(() => properties.filter((row) => (draft[row.key] ?? '') !== row.value), [draft, properties]);
  const errors = useMemo(() => properties.map((row) => validate(row, draft[row.key] ?? '')).filter(Boolean), [draft, properties]);
  const canSave = properties.length > 0 && changed.length > 0 && errors.length === 0 && !busy;

  return (
    <section className="card">
      <div className="card-title-row">
        <div>
          <p className="eyebrow">Настройки</p>
          <h2>server.properties</h2>
        </div>
        <div className="inline-actions">
          <button disabled={busy} onClick={onRefresh}>Прочитать</button>
          <button className="primary" disabled={!canSave} onClick={() => onSave(draft)}>Сохранить с backup</button>
        </div>
      </div>

      <div className="notice safe">Редактируются только allowlist-поля. Остальной файл сохраняется без пересортировки и удаления строк. Перед записью helper создаёт backup `server.properties.bak-*`.</div>

      <div className="settings-list">
        {properties.length === 0 && <p className="hint">Нажмите “Прочитать”, чтобы загрузить настройки.</p>}
        {properties.map((row) => {
          const value = draft[row.key] ?? '';
          const error = validate(row, value);
          const rowChanged = value !== row.value;
          return (
            <label className={rowChanged ? 'setting-row changed' : 'setting-row'} key={row.key}>
              <span>
                <strong>{row.key}</strong>
                <em>{row.description}</em>
                {row.recommended && <em>Рекомендовано: {row.recommended}</em>}
                {row.warning && <em className="text-warn">{row.warning}</em>}
                {error && <em className="text-danger">{error}</em>}
              </span>
              {row.kind === 'boolean' ? (
                <select value={value} disabled={busy || !row.editable} onChange={(event) => setDraft({ ...draft, [row.key]: event.target.value })}>
                  <option value="true">true</option>
                  <option value="false">false</option>
                </select>
              ) : (
                <input value={value} disabled={busy || !row.editable} onChange={(event) => setDraft({ ...draft, [row.key]: event.target.value })} />
              )}
            </label>
          );
        })}
      </div>

      {changed.length > 0 && (
        <div className="diff-preview">
          <h3>Diff preview</h3>
          {changed.map((row) => (
            <pre key={row.key}>{row.key}: {row.value || '(empty)'} → {draft[row.key] || '(empty)'}</pre>
          ))}
          <p className="hint">Restart будет предложен отдельно. Приложение не перезапускает сервер автоматически после изменения настроек.</p>
        </div>
      )}
    </section>
  );
}
