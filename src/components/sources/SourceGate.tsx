import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '../ui';
import { useSources, type SourceKey } from '../../lib/sources';
import { useAuthStore } from '../../lib/authStore';

const INPUT_CLASS = `min-w-0 w-full border-b border-line-strong bg-transparent pb-1
  font-mono text-caption tracking-[0.04em] text-ink outline-none
  transition-colors duration-200 ease-nd
  placeholder:uppercase placeholder:text-ink-disabled focus:border-ink-display`;

/**
 * Shows `children` only once the app is set up and this user has pasted a
 * widget token for it. Until then: who has to do what, in one line.
 */
export default function SourceGate({ source: key, children }: { source: SourceKey; children: ReactNode }) {
  const load = useSources((s) => s.load);
  const loaded = useSources((s) => s.loaded);
  const listError = useSources((s) => s.error);
  const source = useSources((s) => s.sources[key]);
  const isAdmin = useAuthStore((s) => Boolean(s.user?.isAdmin));

  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);

  if (!loaded) return <p className="nd-label text-ink-disabled">[LOADING…]</p>;
  if (listError || !source) {
    return <p className="nd-caption text-accent">[ERROR: {listError ?? 'Unknown app'}]</p>;
  }
  if (!source.configured) {
    return (
      <p className="nd-caption text-ink-disabled">
        {isAdmin
          ? `Add the URL of ${source.name} in Admin → Connected apps.`
          : `${source.name} is not set up yet. Ask an admin to add it.`}
      </p>
    );
  }
  if (!source.connected) return <ConnectForm source={key} />;
  return <>{children}</>;
}

/** Paste a widget token. Used by the gate and, to replace a token, in settings. */
export function ConnectForm({ source: key, onDone }: { source: SourceKey; onDone?: () => void }) {
  const source = useSources((s) => s.sources[key]);
  const connect = useSources((s) => s.connect);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!source) return null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await connect(key, token.trim());
      setToken('');
      onDone?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <p className="nd-caption">
        Create a widget token in{' '}
        {source.tokenUrl ? (
          <a
            href={source.tokenUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-ink-display underline decoration-line-strong underline-offset-4 hover:decoration-ink-display"
          >
            {source.name} → {source.tokenHint}
          </a>
        ) : (
          `${source.name} → ${source.tokenHint}`
        )}{' '}
        and paste it here. It can only read.
      </p>
      <input
        value={token}
        onChange={(e) => setToken(e.target.value)}
        placeholder="wgt_…"
        aria-label={`${source.name} widget token`}
        autoComplete="off"
        spellCheck={false}
        className={INPUT_CLASS}
      />
      {error && <p className="nd-caption text-accent">[{error}]</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="primary" disabled={busy || !token.trim()}>
          {busy ? 'Checking…' : 'Connect'}
        </Button>
        {onDone && (
          <Button type="button" size="sm" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

/** Settings block: who the token belongs to, replace it, or disconnect. */
export function SourceSettings({ source: key }: { source: SourceKey }) {
  const source = useSources((s) => s.sources[key]);
  const disconnect = useSources((s) => s.disconnect);
  const [replacing, setReplacing] = useState(false);

  if (!source?.connected) return null;

  return (
    <div className="border-t border-line pt-5">
      <p className="nd-label mb-2">{source.name}</p>
      {replacing ? (
        <ConnectForm source={key} onDone={() => setReplacing(false)} />
      ) : (
        <>
          <p className="nd-caption">
            Connected{source.account ? ` as ${source.account}` : ''}.
          </p>
          <div className="mt-3 flex gap-2">
            <Button type="button" size="sm" onClick={() => setReplacing(true)}>
              New token
            </Button>
            <Button type="button" size="sm" variant="destructive" onClick={() => void disconnect(key)}>
              Disconnect
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

/** A native select styled like the rest of the settings. */
export function Picker<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | null;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <label className="block">
      <span className="nd-label mb-2 block">{label}</span>
      <select
        value={value === null ? '' : String(value)}
        onChange={(e) => {
          const picked = options.find((o) => String(o.value) === e.target.value);
          if (picked) onChange(picked.value);
        }}
        className="w-full rounded-control border border-line-strong bg-surface px-3 py-2
          font-mono text-caption uppercase tracking-[0.06em] text-ink outline-none
          transition-colors duration-200 ease-nd focus:border-ink-display"
      >
        {value === null && <option value="">—</option>}
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
