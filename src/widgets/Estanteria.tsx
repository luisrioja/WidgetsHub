import { useCallback, useState } from 'react';
import WidgetPanel from '../components/WidgetPanel';
import SourceGate, { Picker, SourceSettings } from '../components/sources/SourceGate';
import { useWidgetStore } from '../lib/widgetStore';
import { readState, writeState } from '../lib/syncStorage';
import { appLink, sourceUrl, useSources } from '../lib/sources';
import { useSourceData } from '../lib/useSourceData';

export const title = 'Shelf';
export const defaultSize = { cols: 1, rows: 1 };

/* ============================================================
   Model — Argos' GET /api/widget/environments[/:id/shelf]
   ============================================================ */

interface Environment {
  id: number;
  name: string;
}

interface ShelfItem {
  id: number;
  name: string;
  detail: string | null;
  kind: 'item' | 'box';
  qty: number;
  unit: string;
  status: 'in' | 'out';
  label: string | null;
  photo: string | null;
  inside: number;
}

interface Shelf {
  environment: Environment;
  pending: number;
  total: number;
  items: ShelfItem[];
}

const STORAGE_KEY = 'widgethub-argos';
const REFRESH_MS = 60_000;
const PER_BOARD = 4;
const BOARDS = 3;

export default function Estanteria() {
  const hideWidget = useWidgetStore((s) => s.hideWidget);
  const source = useSources((s) => s.sources.argos);
  const [envId, setEnvId] = useState<number | null>(
    () => readState<{ envId?: number | null }>(STORAGE_KEY, {}).envId ?? null,
  );
  const environments = useSourceData<{ environments: Environment[] }>('argos', 'environments');
  const list = environments.data?.environments ?? [];
  const env = list.find((e) => e.id === envId) ?? list[0] ?? null;
  const shelf = useSourceData<Shelf>(
    'argos',
    env ? `environments/${env.id}/shelf` : null,
    undefined,
    REFRESH_MS,
  );

  const pick = useCallback((id: number) => {
    setEnvId(id);
    writeState(STORAGE_KEY, { envId: id });
  }, []);

  const href = appLink(source, env ? `/e/${env.id}` : '/');
  // A shelf of the environment picked before must not pass as the current one.
  const s = shelf.data?.environment.id === env?.id ? shelf.data : null;
  const shown = s?.items.slice(0, PER_BOARD * BOARDS) ?? [];
  const boards = Array.from({ length: Math.ceil(shown.length / PER_BOARD) }, (_, i) =>
    shown.slice(i * PER_BOARD, (i + 1) * PER_BOARD),
  );
  const error = environments.error ?? shelf.error;

  return (
    <WidgetPanel
      title="Shelf"
      onHide={() => hideWidget('Estanteria')}
      href={href}
      signal={Boolean(s?.pending)}
      settingsContent={<SourceSettings source="argos" />}
    >
      <SourceGate source="argos">
        <div className="flex flex-1 flex-col gap-4">
          {list.length > 1 ? (
            <Picker
              label="Place"
              value={env?.id ?? null}
              options={list.map((e) => ({ value: e.id, label: e.name }))}
              onChange={pick}
            />
          ) : (
            env && <span className="nd-label">{env.name}</span>
          )}
          {error && <p className="nd-caption text-accent">[{error}]</p>}
          {s && s.total === 0 && <p className="nd-caption text-ink-disabled">Nothing on the shelf yet.</p>}

          {s && s.total > 0 && (
            <a href={href} target="_blank" rel="noopener noreferrer" title="Open in Argos" className="block">
              {boards.map((board) => (
                <div key={board[0].id} className="mb-3">
                  <ul className="grid grid-cols-4 items-end gap-2 border-b-4 border-line-strong px-1">
                    {board.map((i) => (
                      <Thing key={i.id} item={i} />
                    ))}
                  </ul>
                  <ul className="grid grid-cols-4 gap-2 px-1 pt-1" aria-hidden="true">
                    {board.map((i) => (
                      <li key={i.id} className="min-w-0">
                        <span className="nd-caption block truncate text-ink">{i.name}</span>
                        <span className="nd-data block text-caption text-ink-muted">
                          {i.status === 'out' ? 'OUT' : i.kind === 'box' ? `${i.inside} in` : `×${i.qty}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </a>
          )}

          {s && (s.pending > 0 || s.total > shown.length) && (
            <div className="mt-auto flex justify-between gap-3">
              <span className="nd-caption text-accent">{s.pending > 0 ? `${s.pending} to confirm` : ''}</span>
              {s.total > shown.length && (
                <span className="nd-caption text-ink-disabled">{s.total - shown.length} more</span>
              )}
            </div>
          )}
        </div>
      </SourceGate>
    </WidgetPanel>
  );
}

/** What stands on the board: its photo, its label if it is a box, or its initial. */
function Thing({ item: i }: { item: ShelfItem }) {
  const state = i.status === 'out' ? 'out' : i.kind === 'box' ? `${i.inside} inside` : `${i.qty} ${i.unit}`;
  return (
    <li
      className={`flex aspect-square min-w-0 items-end ${i.status === 'out' ? 'opacity-30' : ''}`}
      title={[i.name, i.detail, state].filter(Boolean).join(' · ')}
    >
      {i.photo ? (
        <img src={sourceUrl('argos', `photos/${i.photo}`)} alt={`${i.name}, ${state}`} loading="lazy" className="h-full w-full rounded-t-[4px] object-cover" />
      ) : (
        <span
          role="img"
          aria-label={`${i.name}, ${state}`}
          className={`nd-data flex w-full items-center justify-center overflow-hidden rounded-t-[4px] border border-b-0 border-line-strong text-ink-display ${i.kind === 'box' ? 'h-2/3 px-1 text-[9px]' : 'h-full text-subheading'}`}
        >
          {i.kind === 'box' ? (i.label ?? 'BOX') : i.name.charAt(0).toUpperCase()}
        </span>
      )}
    </li>
  );
}
