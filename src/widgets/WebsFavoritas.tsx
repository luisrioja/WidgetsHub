import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import WidgetPanel from '../components/WidgetPanel';
import { Button, Glyph, Icon } from '../components/ui';
import { GLYPH_NAMES, isGlyphName, type GlyphName } from '../lib/glyphs';
import { useWidgetStore } from '../lib/widgetStore';
import { readState, writeState } from '../lib/syncStorage';

export const title = 'Favorites';
export const defaultSize = { cols: 1, rows: 1 };

/* ============================================================
   Model
   ============================================================ */

interface Site {
  id: string;
  name: string;
  url: string;
  /** A picked glyph shown instead of the favicon. Absent means the favicon. */
  icon?: GlyphName;
}

const STORAGE_KEY = 'widgethub-favorites';

function loadSites(): Site[] {
  const saved = readState<{ sites?: Site[] } | null>(STORAGE_KEY, null);
  return (saved?.sites ?? []).map((site) =>
    isGlyphName(site.icon) ? site : { ...site, icon: undefined },
  );
}

/**
 * Accepts what people actually type ("github.com", "https://x.com/foo") and
 * returns a full URL, or null. Only http(s) is allowed: these become hrefs, and
 * a `javascript:` URL saved here would run on click.
 */
function normalizeUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null;
    return url.href;
  } catch {
    return null;
  }
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** "github.com" → "Github". Only a default; the name can be typed in. */
function nameFromUrl(url: string): string {
  const label = hostnameOf(url).split('.')[0] ?? '';
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/**
 * Favicons come from Google's favicon service, which serves a usable size for
 * almost any domain. It does mean the domain is sent to Google when the icon
 * loads; the page itself never is.
 */
function faviconUrl(url: string): string {
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostnameOf(url))}&sz=128`;
}

/* ============================================================
   Component
   ============================================================ */

export default function WebsFavoritas() {
  const [sites, setSites] = useState<Site[]>(loadSites);
  const [adding, setAdding] = useState(false);
  const hideWidget = useWidgetStore((s) => s.hideWidget);

  useEffect(() => {
    writeState(STORAGE_KEY, { sites });
  }, [sites]);

  const add = (url: string, name: string, icon?: GlyphName) => {
    setSites((prev) => [...prev, { id: crypto.randomUUID(), url, name, icon }]);
    setAdding(false);
  };

  const patch = (id: string, changes: Partial<Site>) =>
    setSites((prev) => prev.map((s) => (s.id === id ? { ...s, ...changes } : s)));

  const remove = (id: string) => setSites((prev) => prev.filter((s) => s.id !== id));

  const move = (id: string, delta: -1 | 1) =>
    setSites((prev) => {
      const from = prev.findIndex((s) => s.id === id);
      const to = from + delta;
      if (from < 0 || to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });

  return (
    <WidgetPanel
      title="Favorites"
      onHide={() => hideWidget('WebsFavoritas')}
      settingsContent={
        <FavoritesSettings sites={sites} onPatch={patch} onRemove={remove} onMove={move} />
      }
    >
      <div className="flex flex-1 flex-col">
        {/* Tooltips pop above the icons, so this grid must never clip. */}
        <ul className="grid grid-cols-4 gap-x-3 gap-y-4">
          {sites.map((site) => (
            <li key={site.id} className="flex justify-center">
              <AppIcon site={site} />
            </li>
          ))}

          {!adding && (
            <li className="flex justify-center">
              <button
                onClick={() => setAdding(true)}
                title="Add website"
                aria-label="Add website"
                className="flex aspect-square w-full max-w-14 items-center justify-center
                  rounded-[14px] border border-dashed border-line-strong text-ink-disabled
                  transition-colors duration-200 ease-nd
                  hover:border-ink-display hover:text-ink-display"
              >
                <Icon name="plus" size={20} />
              </button>
            </li>
          )}
        </ul>

        {sites.length === 0 && !adding && (
          <p className="nd-caption mt-4 text-ink-disabled">Add your first website</p>
        )}

        {adding && <AddSiteForm onAdd={add} onCancel={() => setAdding(false)} />}
      </div>
    </WidgetPanel>
  );
}

/* ============================================================
   App icon
   ============================================================ */

function AppIcon({ site }: { site: Site }) {
  const [failed, setFailed] = useState(false);

  return (
    <a
      href={site.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={site.name}
      className="group relative flex aspect-square w-full max-w-14 items-center justify-center
        rounded-[14px] border border-line bg-surface-raised
        transition-colors duration-200 ease-nd hover:border-ink-display
        focus-visible:border-ink-display"
    >
      {site.icon ? (
        <Glyph name={site.icon} size={26} className="text-ink-display" />
      ) : failed ? (
        <span className="font-mono text-subheading uppercase text-ink-display">
          {(site.name || hostnameOf(site.url)).charAt(0)}
        </span>
      ) : (
        <img
          src={faviconUrl(site.url)}
          alt=""
          width={28}
          height={28}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-7 w-7 rounded-tech"
        />
      )}

      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2
          whitespace-nowrap rounded-tech bg-ink-display px-2 py-1 font-mono text-label
          uppercase tracking-[0.08em] text-canvas opacity-0
          transition-opacity duration-200 ease-nd
          group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        {site.name}
      </span>
    </a>
  );
}

/* ============================================================
   Add form
   ============================================================ */

const INPUT_CLASS = `min-w-0 w-full border-b border-line-strong bg-transparent pb-1
  font-mono text-caption tracking-[0.06em] text-ink outline-none
  transition-colors duration-200 ease-nd
  placeholder:uppercase placeholder:text-ink-disabled focus:border-ink-display`;

function AddSiteForm({
  onAdd,
  onCancel,
}: {
  onAdd: (url: string, name: string, icon?: GlyphName) => void;
  onCancel: () => void;
}) {
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [icon, setIcon] = useState<GlyphName | undefined>(undefined);
  const [error, setError] = useState(false);
  const urlRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    urlRef.current?.focus();
  }, []);

  const submit = () => {
    const normalized = normalizeUrl(url);
    if (!normalized) {
      setError(true);
      return;
    }
    onAdd(normalized, name.trim() || nameFromUrl(normalized), icon);
  };

  const preview = normalizeUrl(url);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') submit();
    if (e.key === 'Escape') onCancel();
  };

  return (
    <div className="mt-5 space-y-4 border-t border-line pt-4">
      <div>
        <input
          ref={urlRef}
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setError(false);
          }}
          onKeyDown={onKeyDown}
          placeholder="URL — e.g. github.com"
          aria-label="Website URL"
          aria-invalid={error}
          inputMode="url"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          className={`${INPUT_CLASS} ${error ? 'border-accent' : ''}`}
        />
        {error && <p className="nd-caption mt-1 text-accent">Not a valid web address</p>}
      </div>

      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Name (optional)"
        aria-label="Website name"
        autoComplete="off"
        className={INPUT_CLASS}
      />

      <div>
        <p className="nd-label mb-2">Icon</p>
        <IconPicker value={icon} onChange={setIcon} siteUrl={preview} />
      </div>

      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" onClick={submit} disabled={!url.trim()}>
          Add
        </Button>
      </div>
    </div>
  );
}

/* ============================================================
   Icon picker
   ============================================================ */

/**
 * "Auto" (the site's own favicon) followed by every glyph. Auto previews the
 * favicon once there is a URL to fetch it for.
 */
function IconPicker({
  value,
  onChange,
  siteUrl,
}: {
  value: GlyphName | undefined;
  onChange: (icon: GlyphName | undefined) => void;
  siteUrl: string | null;
}) {
  const optionClass = (selected: boolean) =>
    `flex aspect-square w-full items-center justify-center rounded-control border
      transition-colors duration-200 ease-nd
      ${
        selected
          ? 'border-ink-display text-ink-display'
          : 'border-line text-ink-muted hover:border-line-strong hover:text-ink-display'
      }`;

  return (
    <div
      role="group"
      aria-label="Icon"
      className="grid grid-cols-[repeat(auto-fill,minmax(32px,1fr))] gap-1.5"
    >
      <button
        type="button"
        onClick={() => onChange(undefined)}
        aria-pressed={value === undefined}
        title="Website icon"
        aria-label="Website icon"
        className={optionClass(value === undefined)}
      >
        {siteUrl ? (
          <img
            src={faviconUrl(siteUrl)}
            alt=""
            width={16}
            height={16}
            referrerPolicy="no-referrer"
            className="h-4 w-4"
          />
        ) : (
          <span className="font-mono text-[9px] uppercase tracking-[0.04em]">Auto</span>
        )}
      </button>

      {GLYPH_NAMES.map((glyph) => (
        <button
          key={glyph}
          type="button"
          onClick={() => onChange(glyph)}
          aria-pressed={value === glyph}
          title={glyph}
          aria-label={glyph}
          className={optionClass(value === glyph)}
        >
          <Glyph name={glyph} size={16} />
        </button>
      ))}
    </div>
  );
}

/* ============================================================
   Settings
   ============================================================ */

function FavoritesSettings({
  sites,
  onPatch,
  onRemove,
  onMove,
}: {
  sites: Site[];
  onPatch: (id: string, changes: Partial<Site>) => void;
  onRemove: (id: string) => void;
  onMove: (id: string, delta: -1 | 1) => void;
}) {
  const [pickingId, setPickingId] = useState<string | null>(null);

  if (sites.length === 0) {
    return <p className="text-body-sm text-ink-muted">No websites saved yet.</p>;
  }

  return (
    <div>
      <p className="nd-label mb-2">Websites</p>
      <ul>
        {sites.map((site, index) => (
          <li key={site.id} className="border-b border-line py-2 last:border-b-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPickingId((id) => (id === site.id ? null : site.id))}
                aria-expanded={pickingId === site.id}
                title="Change icon"
                aria-label={`Change icon of ${site.name}`}
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-control border
                  bg-surface-raised transition-colors duration-200 ease-nd
                  ${pickingId === site.id ? 'border-ink-display' : 'border-line hover:border-line-strong'}`}
              >
                {site.icon ? (
                  <Glyph name={site.icon} size={16} className="text-ink-display" />
                ) : (
                  <img
                    src={faviconUrl(site.url)}
                    alt=""
                    width={16}
                    height={16}
                    referrerPolicy="no-referrer"
                    className="h-4 w-4"
                  />
                )}
              </button>

              <div className="min-w-0 flex-1">
                <input
                  defaultValue={site.name}
                  onBlur={(e) => {
                    const name = e.target.value.trim();
                    if (name && name !== site.name) onPatch(site.id, { name });
                    else e.target.value = site.name;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                  aria-label={`Name of ${hostnameOf(site.url)}`}
                  className="w-full bg-transparent text-body-sm text-ink outline-none
                    focus:border-b focus:border-ink-display"
                />
                <p className="nd-caption truncate text-ink-disabled">{hostnameOf(site.url)}</p>
              </div>

              <RowAction
                label="Move left"
                disabled={index === 0}
                onClick={() => onMove(site.id, -1)}
              >
                <span className="font-mono text-caption">←</span>
              </RowAction>
              <RowAction
                label="Move right"
                disabled={index === sites.length - 1}
                onClick={() => onMove(site.id, 1)}
              >
                <span className="font-mono text-caption">→</span>
              </RowAction>
              <RowAction
                label="Delete"
                onClick={() => onRemove(site.id)}
                className="hover:text-accent"
              >
                <Icon name="trash" size={14} />
              </RowAction>
            </div>

            {pickingId === site.id && (
              <div className="mt-3">
                <IconPicker
                  value={site.icon}
                  onChange={(icon) => onPatch(site.id, { icon })}
                  siteUrl={site.url}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function RowAction({
  label,
  onClick,
  disabled = false,
  className = '',
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-tech text-ink-disabled
        transition-colors duration-200 ease-nd hover:text-ink-display
        disabled:pointer-events-none disabled:opacity-30 ${className}`}
    >
      {children}
    </button>
  );
}
