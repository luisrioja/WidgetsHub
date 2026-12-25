import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import WidgetPanel from '../components/WidgetPanel';
import { Button, Icon, IconButton, Segmented } from '../components/ui';
import SourceGate, { Picker, SourceSettings } from '../components/sources/SourceGate';
import { useWidgetStore } from '../lib/widgetStore';
import { readState, writeState } from '../lib/syncStorage';
import { appLink, sourcePost, sourceUrl, useSources } from '../lib/sources';
import { useSourceData } from '../lib/useSourceData';
import { useNow } from '../lib/useNow';
import { formatAgo, formatIn, parseServerDate } from '../lib/time';
import { ApiError } from '../lib/api';

export const title = 'Argos';
export const defaultSize = { cols: 1, rows: 1 };

/* ============================================================
   Model — Argos' /api/widget/environments[/:id/…]
   ============================================================ */

interface Environment {
  id: number;
  name: string;
}

interface Places {
  /** The user allowed this token to confirm proposals and to see the last opening. */
  full?: boolean;
  environments: Environment[];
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

interface GoneItem {
  id: number;
  name: string;
  brand: string | null;
  detail: string | null;
  kind: 'item' | 'box';
  label: string | null;
  photo: string | null;
  /** Only for what is out: since when. */
  since?: string | null;
}

interface Alerts {
  environment: Environment;
  total: number;
  out: GoneItem[];
  empty: GoneItem[];
}

type Action = 'add' | 'remove' | 'out' | 'in' | 'set';
type Crop = [number, number, number, number];

interface Proposal {
  id: number;
  action: Action;
  /** An order on its way, not something that went in. */
  expected: boolean;
  name: string;
  brand: string | null;
  detail: string | null;
  kind: 'item' | 'box';
  label: string | null;
  qty: number;
  unit: string | null;
  contents: number;
  reason: string | null;
  unsure: boolean;
  /** Analysed long after the opening: it may already be noted. */
  late: boolean;
  photo: string | null;
  crop: Crop | null;
  is_new: boolean;
  at: string | null;
}

interface Proposals {
  environment: Environment;
  total: number;
  suggestions: Proposal[];
}

interface Opening {
  environment: Environment;
  ai: 'ok' | 'down' | 'off';
  retry_at: string | null;
  event: {
    id: number;
    status: 'pending' | 'analysing' | 'done' | 'failed';
    summary: string | null;
    started_at: string;
    frame: string | null;
    frames: number;
  } | null;
}

type View = 'shelf' | 'gone' | 'opening' | 'show';

interface Saved {
  envId?: number | null;
  view?: View;
}

const STORAGE_KEY = 'widgethub-argos';
const REFRESH_MS = 60_000;
const PER_BOARD = 4;
const BOARDS = 3;
const SLIDE_MS = 8_000;
/** After a yes or a no, the next proposal lands under the same finger. */
const SETTLE_MS = 600;
const PORTRAIT_PX = 640;

const photoUrl = (id: string) => sourceUrl('argos', `photos/${id}`);
const VIEWS: readonly View[] = ['shelf', 'gone', 'opening', 'show'];

/* ============================================================
   Widget
   ============================================================ */

export default function Estanteria() {
  const hideWidget = useWidgetStore((s) => s.hideWidget);
  const source = useSources((s) => s.sources.argos);
  const [saved, setSaved] = useState<Saved>(() => readState<Saved>(STORAGE_KEY, {}));
  const view = saved.view && VIEWS.includes(saved.view) ? saved.view : 'shelf';

  const places = useSourceData<Places>('argos', 'environments', undefined, REFRESH_MS);
  const list = places.data?.environments ?? [];
  const full = Boolean(places.data?.full);
  const env = list.find((e) => e.id === saved.envId) ?? list[0] ?? null;
  const at = (what: string) => (env ? `environments/${env.id}/${what}` : null);

  const shelf = useSourceData<Shelf>('argos', at('shelf'), undefined, REFRESH_MS);
  const alerts = useSourceData<Alerts>('argos', at('alerts'), undefined, REFRESH_MS);
  // Data of the place picked before must not pass as the current one.
  const s = shelf.data?.environment.id === env?.id ? shelf.data : null;
  const gone = alerts.data?.environment.id === env?.id ? alerts.data : null;

  const save = useCallback((change: Saved) => {
    setSaved((prev) => {
      const next = { ...prev, ...change };
      writeState(STORAGE_KEY, next);
      return next;
    });
  }, []);

  const { reload: reloadShelf } = shelf;
  const { reload: reloadAlerts } = alerts;
  const onSettled = useCallback(() => {
    reloadShelf();
    reloadAlerts();
  }, [reloadShelf, reloadAlerts]);

  const href = appLink(source, env ? `/e/${env.id}` : '/');
  const error = places.error ?? shelf.error ?? alerts.error;
  const goneCount = gone?.total ?? 0;

  return (
    <WidgetPanel
      title={title}
      onHide={() => hideWidget('Estanteria')}
      href={href}
      signal={Boolean(s?.pending)}
      settingsContent={
        <>
          <SourceSettings source="argos" />
          {source?.connected && (
            <p className="nd-caption">
              {full
                ? 'This token may confirm proposals and see the last opening.'
                : 'This token can only read the shelf.'}{' '}
              Change it in Argos → {source.tokenHint}.
            </p>
          )}
        </>
      }
    >
      <SourceGate source="argos">
        <div className="flex flex-1 flex-col gap-4">
          {list.length > 1 ? (
            <Picker
              label="Place"
              value={env?.id ?? null}
              options={list.map((e) => ({ value: e.id, label: e.name }))}
              onChange={(envId) => save({ envId })}
            />
          ) : (
            env && <span className="nd-label">{env.name}</span>
          )}
          {error && <p className="nd-caption text-accent">[{error}]</p>}

          {/* Keyed by place, to start afresh in each one. The prefixes matter: these are
              siblings, and two with the same key get duplicated on screen. */}
          {env && s && s.pending > 0 && (
            full ? (
              <Confirm key={`confirm-${env.id}`} envId={env.id} pending={s.pending} href={href} onSettled={onSettled} />
            ) : (
              <p className="nd-caption border-b border-line pb-4">
                <span className="text-accent">{s.pending} to confirm.</span>{' '}
                <NeedsPermission what="answer from here" />
              </p>
            )
          )}

          <Segmented
            label="View"
            value={view}
            options={[
              { value: 'shelf', label: 'Shelf' },
              { value: 'gone', label: goneCount > 0 ? `Gone ${goneCount}` : 'Gone' },
              { value: 'opening', label: 'Opening' },
              { value: 'show', label: 'Show' },
            ]}
            onChange={(next) => save({ view: next })}
            className="[&>button]:px-1"
          />

          {view === 'shelf' && s && <ShelfView shelf={s} href={href} />}
          {view === 'gone' && gone && <GoneView gone={gone} href={href} />}
          {view === 'opening' && env && (
            full ? (
              <OpeningView key={`opening-${env.id}`} envId={env.id} href={href} />
            ) : (
              places.data && (
                <p className="nd-caption">
                  <NeedsPermission what="see the last opening" />
                </p>
              )
            )
          )}
          {view === 'show' && s && <ShowView key={`show-${s.environment.id}`} items={s.items} />}
        </div>
      </SourceGate>
    </WidgetPanel>
  );
}

/** What is missing for the parts a read-only token does not reach. */
function NeedsPermission({ what }: { what: string }) {
  const source = useSources((s) => s.sources.argos);
  return (
    <>
      To {what}, turn the permission on in{' '}
      {source?.tokenUrl ? (
        <a
          href={source.tokenUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-ink-display underline decoration-line-strong underline-offset-4 hover:decoration-ink-display"
        >
          Argos → {source.tokenHint}
        </a>
      ) : (
        'Argos'
      )}
      .
    </>
  );
}

/* ============================================================
   To confirm — one proposal at a time: yes, no, or fix it in Argos
   ============================================================ */

const VERB: Record<Action, string> = {
  add: 'Went in',
  remove: 'Came out',
  out: 'Taken out',
  in: 'Back in',
  set: 'Correct to',
};

function Confirm({
  envId,
  pending,
  href,
  onSettled,
}: {
  envId: number;
  pending: number;
  href?: string;
  onSettled: () => void;
}) {
  const data = useSourceData<Proposals>('argos', `environments/${envId}/suggestions`, undefined, REFRESH_MS);
  const [settled, setSettled] = useState<readonly number[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { reload } = data;

  // A new proposal can arrive before this list is due: the shelf counts them.
  useEffect(() => reload(), [pending, reload]);

  const queue = (data.data?.suggestions ?? []).filter((p) => !settled.includes(p.id));
  const p = queue.length > 0 ? queue[skipped % queue.length] : null;
  if (!p) return data.error ? <p className="nd-caption text-accent">[{data.error}]</p> : null;

  const answer = async (yes: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (yes) {
        // Same as in Argos: a new thing keeps its own portrait, not the whole frame.
        const photo =
          p.is_new && p.photo && p.crop
            ? await cropSquare(photoUrl(p.photo), p.crop, PORTRAIT_PX).catch(() => null)
            : null;
        await sourcePost('argos', `suggestions/${p.id}/accept`, { photo });
      } else {
        await sourcePost('argos', `suggestions/${p.id}/reject`);
      }
      setSettled((prev) => [...prev, p.id]);
      onSettled();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      // Somebody answered it first, or the token lost its permission: look again.
      if (err instanceof ApiError && [403, 404, 409].includes(err.status)) onSettled();
      reload();
    } finally {
      window.setTimeout(() => setBusy(false), SETTLE_MS);
    }
  };

  const amount =
    p.kind !== 'box' && (p.qty !== 1 || p.action === 'set')
      ? `${p.qty}${!p.unit || p.unit === 'ud' ? ' ×' : ` ${p.unit}`} `
      : '';
  const seen = parseServerDate(p.at);

  return (
    <section aria-label="To confirm" className="flex flex-col gap-3 border-b border-line pb-4">
      <div className="flex items-center justify-between gap-3">
        <span className="nd-label text-accent">{queue.length} to confirm</span>
        {queue.length > 1 && (
          <button
            onClick={() => setSkipped((n) => n + 1)}
            disabled={busy}
            className="nd-label flex min-h-9 items-center gap-1 hover:text-ink-display disabled:opacity-40"
          >
            Next <Icon name="chevronRight" size={14} />
          </button>
        )}
      </div>
      <div className="flex gap-3" aria-live="polite">
        <Portrait key={p.id} proposal={p} />
        <div className="min-w-0 flex-1">
          <p className="nd-label">{p.expected ? 'On its way' : VERB[p.action]}</p>
          <p className="mt-1 text-body-sm break-words text-ink-display">
            {amount}
            {p.name}
          </p>
          {(p.brand || p.detail || p.label) && (
            <p className="nd-caption break-words">{[p.brand, p.detail, p.label].filter(Boolean).join(' · ')}</p>
          )}
          {p.contents > 0 && <p className="nd-caption">With {p.contents} inside</p>}
          {seen !== null && <Ago then={seen} />}
        </div>
      </div>
      {p.reason && <p className="nd-caption break-words">{p.reason}</p>}
      {p.late && (
        <p className="nd-caption text-warning">[LATE] Looked at long after the opening: it may already be noted.</p>
      )}
      {p.unsure && <p className="nd-caption text-warning">[NOT SURE] Check it before saying yes.</p>}
      {error && <p className="nd-caption text-accent" role="alert">[{error}]</p>}
      <div className="flex gap-2">
        <Button className="flex-1" disabled={busy} onClick={() => void answer(false)}>
          No
        </Button>
        <Button className="flex-1" variant="primary" disabled={busy} onClick={() => void answer(true)}>
          Yes
        </Button>
      </div>
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="nd-caption self-start underline decoration-line-strong underline-offset-4 hover:text-ink-display"
        >
          Not quite? Correct it in Argos
        </a>
      )}
    </section>
  );
}

/** The thing cut out of the frame it was seen in. */
function Portrait({ proposal: p }: { proposal: Proposal }) {
  const [src, setSrc] = useState<string | null>(null);
  const { photo, crop } = p;
  const cropKey = JSON.stringify(crop);

  useEffect(() => {
    if (!photo) return;
    let current = true;
    cropSquare(photoUrl(photo), JSON.parse(cropKey) as Crop | null, 240)
      .then((url) => {
        if (current) setSrc(url);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [photo, cropKey]);

  return src ? (
    <img src={src} alt={`${p.name}, as the camera saw it`} className="h-24 w-24 shrink-0 rounded-control object-cover" />
  ) : (
    <Initial name={p.name} className="h-24 w-24 shrink-0 rounded-control text-heading" />
  );
}

/** Square around `crop` (x, y, width, height, all 0–1) with some air, as Argos cuts it. */
async function cropSquare(url: string, crop: Crop | null, side: number): Promise<string> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const { naturalWidth: W, naturalHeight: H } = img;
  const [x, y, w, h] = crop ?? [0, 0, 1, 1];
  const size = Math.min(Math.max(w * W, h * H) * (crop ? 1.2 : 1), W, H);
  const left = Math.min(Math.max(0, (x + w / 2) * W - size / 2), W - size);
  const top = Math.min(Math.max(0, (y + h / 2) * H - size / 2), H - size);
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  const pen = canvas.getContext('2d');
  if (!pen) throw new Error('No canvas');
  pen.drawImage(img, left, top, size, size, 0, 0, side, side);
  return canvas.toDataURL('image/jpeg', 0.85);
}

/* ============================================================
   Shelf
   ============================================================ */

function ShelfView({ shelf: s, href }: { shelf: Shelf; href?: string }) {
  if (s.total === 0) return <p className="nd-caption text-ink-disabled">Nothing on the shelf yet.</p>;
  const shown = s.items.slice(0, PER_BOARD * BOARDS);
  const boards = Array.from({ length: Math.ceil(shown.length / PER_BOARD) }, (_, i) =>
    shown.slice(i * PER_BOARD, (i + 1) * PER_BOARD),
  );
  return (
    <>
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
      {s.total > shown.length && (
        <span className="nd-caption mt-auto self-end text-ink-disabled">{s.total - shown.length} more</span>
      )}
    </>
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
        <img src={photoUrl(i.photo)} alt={`${i.name}, ${state}`} loading="lazy" className="h-full w-full rounded-t-[4px] object-cover" />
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

function Initial({ name, className = '' }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`nd-data flex items-center justify-center border border-line-strong text-ink-display ${className}`}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

/* ============================================================
   Gone — out and not back yet, and used up
   ============================================================ */

function GoneView({ gone, href }: { gone: Alerts; href?: string }) {
  if (gone.total === 0) {
    return <p className="nd-caption text-ink-disabled">Everything is in its place and nothing has run out.</p>;
  }
  const more = gone.total - gone.out.length - gone.empty.length;
  return (
    <div className="flex flex-col gap-5">
      <GoneList heading="Out" items={gone.out} href={href} />
      <GoneList heading="Used up" items={gone.empty} href={href} />
      {more > 0 && <span className="nd-caption self-end text-ink-disabled">{more} more</span>}
    </div>
  );
}

function GoneList({ heading, items, href }: { heading: string; items: GoneItem[]; href?: string }) {
  if (items.length === 0) return null;
  return (
    <section>
      <h3 className="nd-label mb-1">{heading}</h3>
      <ul className="max-h-[260px] overflow-y-auto">
        {items.map((i) => {
          const since = parseServerDate(i.since);
          return (
            <li key={i.id} className="border-b border-line last:border-b-0">
              <a href={href} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 py-2">
                {i.photo ? (
                  <img src={photoUrl(i.photo)} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-tech object-cover" />
                ) : (
                  <Initial name={i.name} className="h-10 w-10 shrink-0 rounded-tech text-body-sm" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body-sm text-ink">{i.name}</span>
                  <span className="nd-caption block truncate">
                    {[i.brand, i.detail, i.label].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {since !== null && <Ago then={since} />}
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Ago({ then }: { then: number }) {
  const now = useNow(REFRESH_MS);
  return <span className="nd-caption block shrink-0 text-ink-disabled">{formatAgo(then, now)}</span>;
}

/* ============================================================
   Last opening
   ============================================================ */

function OpeningView({ envId, href }: { envId: number; href?: string }) {
  const { data, error } = useSourceData<Opening>('argos', `environments/${envId}/events/latest`, undefined, REFRESH_MS);
  const now = useNow(REFRESH_MS);
  if (!data) return error ? <p className="nd-caption text-accent">[{error}]</p> : null;

  const { event: e, ai } = data;
  const retry = parseServerDate(data.retry_at);
  const when = e ? parseServerDate(e.started_at) : null;
  const text = !e
    ? null
    : e.status === 'done'
      ? (e.summary ?? 'Nothing changed.')
      : e.status === 'failed'
        ? 'It could not be looked at. Try again from Argos.'
        : e.status === 'analysing'
          ? 'Looking at it now…'
          : 'Waiting to be looked at.';

  return (
    <div className="flex flex-col gap-3">
      {ai !== 'ok' && (
        <p className="nd-caption text-warning">
          {ai === 'off'
            ? '[AI OFF] No engine is available: openings wait.'
            : `[AI DOWN] Openings wait.${retry !== null ? ` Next try ${formatIn(retry, now)}.` : ''}`}
        </p>
      )}
      {!e && <p className="nd-caption text-ink-disabled">The camera has not seen an opening yet.</p>}
      {e && (
        <>
          {e.frame && (
            <a href={href} target="_blank" rel="noopener noreferrer" title="Open in Argos">
              <img
                key={e.frame}
                src={photoUrl(e.frame)}
                alt="A frame of the last opening"
                className="max-h-[300px] w-full rounded-control border border-line bg-surface-raised object-contain"
              />
            </a>
          )}
          <div className="flex justify-between gap-3">
            <span className="nd-label">{when !== null ? formatAgo(when, now) : ''}</span>
            <span className="nd-label text-ink-disabled">
              {e.frames} {e.frames === 1 ? 'frame' : 'frames'}
            </span>
          </div>
          <p className={`text-body-sm break-words ${e.status === 'failed' ? 'text-accent' : 'text-ink'}`}>{text}</p>
        </>
      )}
      {error && <p className="nd-caption text-accent">[{error}]</p>}
    </div>
  );
}

/* ============================================================
   Show — the pictures one by one, here or on the whole screen
   ============================================================ */

function ShowView({ items }: { items: ShelfItem[] }) {
  const slides = items.filter((i) => i.photo && i.status === 'in');
  const count = slides.length;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [big, setBig] = useState(false);

  // `index` restarts the wait, so a slide picked by hand gets its full turn.
  useEffect(() => {
    if (paused || count < 2) return;
    const id = window.setTimeout(() => setIndex((n) => (n + 1) % count), SLIDE_MS);
    return () => window.clearTimeout(id);
  }, [paused, count, index]);

  if (count === 0) return <p className="nd-caption text-ink-disabled">Nothing with a picture yet.</p>;

  const position = index % count;
  const item = slides[position];
  const step = (by: number) => setIndex((position + by + count) % count);
  const controls = (extra: ReactNode) => (
    <div className="flex items-center gap-2">
      {count > 1 && (
        <>
          <IconButton label="Previous" onClick={() => step(-1)}>
            <Icon name="chevronLeft" size={18} />
          </IconButton>
          <IconButton label={paused ? 'Play' : 'Pause'} onClick={() => setPaused((v) => !v)}>
            <Icon name={paused ? 'play' : 'pause'} size={18} />
          </IconButton>
          <IconButton label="Next" onClick={() => step(1)}>
            <Icon name="chevronRight" size={18} />
          </IconButton>
        </>
      )}
      <span className="nd-label flex-1 text-center">
        {position + 1} / {count}
      </span>
      {extra}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      <img
        key={item.id}
        src={photoUrl(item.photo!)}
        alt={item.name}
        className="aspect-square w-full rounded-control bg-surface-raised object-contain"
      />
      <Caption item={item} />
      {controls(
        <IconButton label="Full screen" onClick={() => setBig(true)}>
          <Icon name="expand" size={18} />
        </IconButton>,
      )}
      {big && (
        <FullScreen onClose={() => setBig(false)}>
          <img
            key={item.id}
            src={photoUrl(item.photo!)}
            alt={item.name}
            className="min-h-0 w-full flex-1 object-contain"
          />
          <Caption item={item} large />
          {controls(
            <IconButton label="Close full screen" onClick={() => setBig(false)}>
              <Icon name="close" size={18} />
            </IconButton>,
          )}
        </FullScreen>
      )}
    </div>
  );
}

function Caption({ item, large = false }: { item: ShelfItem; large?: boolean }) {
  return (
    <div className="min-w-0">
      <p className={`truncate text-ink-display ${large ? 'text-heading' : 'text-body-sm'}`}>{item.name}</p>
      <p className="nd-caption truncate">
        {[item.detail, item.kind === 'box' ? `${item.inside} inside` : `×${item.qty}`].filter(Boolean).join(' · ')}
      </p>
    </div>
  );
}

/**
 * A modal dialog over the page, which also asks for the real full screen where
 * the browser has it (an iPhone does not). Outside the widget's own tree: the
 * drag-and-drop grid transforms its cards, and that would trap it inside one.
 */
function FullScreen({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = dialog.current;
    const area = stage.current;
    if (!box || !area) return;
    if (!box.open) box.showModal();
    let entered = false;
    // Leaving the full screen with Esc closes the dialog as well, not just half of it.
    const onChange = () => {
      if (document.fullscreenElement === area) entered = true;
      else if (entered) box.close();
    };
    document.addEventListener('fullscreenchange', onChange);
    area.requestFullscreen?.().catch(() => undefined);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (document.fullscreenElement === area) void document.exitFullscreen();
      box.close();
    };
  }, []);

  return createPortal(
    <dialog
      ref={dialog}
      aria-label="Shelf pictures"
      onClose={(e) => {
        // Already open again: React mounts effects twice in development.
        if (!e.currentTarget.open) onClose();
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-canvas p-0 text-ink"
    >
      <div ref={stage} className="flex h-full flex-col gap-4 bg-canvas p-5 pb-[max(20px,env(safe-area-inset-bottom))]">
        {children}
      </div>
    </dialog>,
    document.body,
  );
}
