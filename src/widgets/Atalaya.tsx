import { useCallback, useState } from 'react';
import WidgetPanel from '../components/WidgetPanel';
import { SegmentedBar } from '../components/ui';
import SourceGate, { Picker, SourceSettings } from '../components/sources/SourceGate';
import { useWidgetStore } from '../lib/widgetStore';
import { readState, writeState } from '../lib/syncStorage';
import { appLink, useSources } from '../lib/sources';
import { useSourceData } from '../lib/useSourceData';
import { useNow } from '../lib/useNow';
import { formatAgo, parseServerDate } from '../lib/time';

export const title = 'Atalaya';
export const defaultSize = { cols: 1, rows: 1 };

/* ============================================================
   Model — Atalaya's GET /api/widget/maquinas[/:nombre]
   ============================================================ */

type Level = 'ok' | 'aviso' | 'sin_datos' | 'critico';

interface MachineItem {
  nombre: string;
  rol: string;
  nivel: Level;
  hace_s: number | null;
}

interface Reason {
  clave: string;
  nivel: Level;
  texto: string;
}

interface Event {
  id: number;
  ts: string;
  clave: string;
  nivel_antes: Level | null;
  nivel_despues: Level;
  detalle: string | null;
}

interface Machine {
  nombre: string;
  rol: string;
  nivel: Level;
  hace_s: number | null;
  cpu: { pct: number } | null;
  gpu: { nombre: string | null; pct: number | null; c: number | null } | null;
  ram: { usada: number; total: number; pct: number } | null;
  discos: { montaje: string | null; pct: number | null; libre: number | null; ro: boolean }[];
  proyectos: { sanos: number; total: number; apagados_desde_atalaya: number };
  motivos: Reason[];
  info: { actualizaciones_seguridad: number | null; reinicio: boolean | null };
  eventos: Event[];
}

const STORAGE_KEY = 'widgethub-atalaya';
const REFRESH_MS = 60_000;

const LEVEL_TEXT: Record<Level, string> = {
  ok: 'text-success',
  aviso: 'text-warning',
  sin_datos: 'text-ink-disabled',
  critico: 'text-accent',
};

const LEVEL_DOT: Record<Level, string> = {
  ok: 'bg-success',
  aviso: 'bg-warning',
  sin_datos: 'bg-ink-disabled',
  critico: 'bg-accent',
};

const LEVEL_LABEL: Record<Level, string> = {
  ok: 'OK',
  aviso: 'WARNING',
  sin_datos: 'NO DATA',
  critico: 'CRITICAL',
};

function barTone(pct: number | null): 'neutral' | 'warning' | 'accent' {
  if (pct === null) return 'neutral';
  if (pct >= 95) return 'accent';
  if (pct >= 85) return 'warning';
  return 'neutral';
}

/* ============================================================
   Component
   ============================================================ */

export default function Atalaya() {
  const hideWidget = useWidgetStore((s) => s.hideWidget);
  const source = useSources((s) => s.sources.atalaya);
  const [machine, setMachine] = useState<string | null>(
    () => readState<{ machine?: string | null }>(STORAGE_KEY, {}).machine ?? null,
  );

  const list = useSourceData<{ maquinas: MachineItem[] }>('atalaya', 'maquinas', undefined, REFRESH_MS);
  const machines = list.data?.maquinas ?? [];
  const current = machines.find((m) => m.nombre === machine) ?? machines[0] ?? null;

  const detail = useSourceData<Machine>(
    'atalaya',
    current ? `maquinas/${encodeURIComponent(current.nombre)}` : null,
    { eventos: 6 },
    REFRESH_MS,
  );

  const pick = useCallback((nombre: string) => {
    setMachine(nombre);
    writeState(STORAGE_KEY, { machine: nombre });
  }, []);

  const m = detail.data && detail.data.nombre === current?.nombre ? detail.data : null;

  return (
    <WidgetPanel
      title="Atalaya"
      onHide={() => hideWidget('Atalaya')}
      href={appLink(source, current ? `/maquina/${encodeURIComponent(current.nombre)}` : '/')}
      signal={m?.nivel === 'critico'}
      status={m ? LEVEL_LABEL[m.nivel] : undefined}
      settingsContent={<SourceSettings source="atalaya" />}
    >
      <SourceGate source="atalaya">
        <div className="flex flex-1 flex-col gap-5">
          {machines.length > 0 && (
            <Picker
              label="Server"
              value={current?.nombre ?? null}
              options={machines.map((x) => ({
                value: x.nombre,
                label: x.nivel === 'ok' ? x.nombre : `${x.nombre} · ${LEVEL_LABEL[x.nivel]}`,
              }))}
              onChange={pick}
            />
          )}

          {(list.error || detail.error) && (
            <p className="nd-caption text-accent">[{list.error ?? detail.error}]</p>
          )}
          {list.data && machines.length === 0 && (
            <p className="nd-caption text-ink-disabled">Atalaya is not watching any server yet.</p>
          )}

          {m && <MachineReadout m={m} />}
        </div>
      </SourceGate>
    </WidgetPanel>
  );
}

function MachineReadout({ m }: { m: Machine }) {
  const now = useNow(30_000);
  const reported = m.hace_s === null ? null : now - m.hace_s * 1000;

  const meters: { label: string; pct: number | null; detail?: string }[] = [];
  if (m.cpu) meters.push({ label: 'CPU', pct: m.cpu.pct });
  if (m.ram) meters.push({ label: 'RAM', pct: m.ram.pct, detail: `${gb(m.ram.usada)} / ${gb(m.ram.total)} GB` });
  if (m.gpu && m.gpu.pct !== null) {
    meters.push({ label: 'GPU', pct: m.gpu.pct, detail: m.gpu.c !== null ? `${Math.round(m.gpu.c)} °C` : undefined });
  }
  for (const d of m.discos) {
    meters.push({
      label: d.montaje ?? 'Disk',
      pct: d.pct,
      detail: d.ro ? 'READ-ONLY' : d.libre !== null ? `${gb(d.libre)} GB free` : undefined,
    });
  }

  return (
    <div className="flex flex-1 flex-col gap-5">
      <div className="flex items-baseline justify-between gap-3">
        <span className={`nd-data text-heading ${LEVEL_TEXT[m.nivel]}`}>{LEVEL_LABEL[m.nivel]}</span>
        <span className="nd-caption text-ink-disabled">
          {reported === null ? 'No report yet' : `Report ${formatAgo(reported, now)}`}
        </span>
      </div>

      {meters.length > 0 && (
        <div className="flex flex-col gap-3">
          {meters.map((x) => (
            <div key={x.label}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="nd-label truncate">{x.label}</span>
                <span className="nd-data text-caption text-ink-display">
                  {x.detail ? <span className="mr-2 text-ink-disabled">{x.detail}</span> : null}
                  {x.pct === null ? '—' : `${Math.round(x.pct)}%`}
                </span>
              </div>
              <div className="mt-1.5">
                <SegmentedBar progress={(x.pct ?? 0) / 100} segments={24} height={5} tone={barTone(x.pct)} label={`${x.label} use`} />
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-line pt-3">
        <span className="nd-caption">
          Projects{' '}
          <span className={m.proyectos.sanos < m.proyectos.total ? 'text-warning' : 'text-ink-display'}>
            {m.proyectos.sanos}/{m.proyectos.total}
          </span>
        </span>
        {m.info.actualizaciones_seguridad ? (
          <span className="nd-caption">
            Security updates <span className="text-warning">{m.info.actualizaciones_seguridad}</span>
          </span>
        ) : null}
        {m.info.reinicio ? <span className="nd-caption text-warning">Reboot pending</span> : null}
      </div>

      {m.motivos.length > 0 && (
        <section>
          <h3 className="nd-label mb-2">Now</h3>
          <ul className="flex flex-col gap-1.5">
            {m.motivos.map((r) => (
              <li key={r.clave} className="flex items-start gap-2">
                <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-pill ${LEVEL_DOT[r.nivel]}`} />
                <span className="text-body-sm text-ink">{r.texto}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {m.eventos.length > 0 && (
        <section>
          <h3 className="nd-label mb-2">Recent alerts</h3>
          <ul className="flex flex-col gap-1.5">
            {m.eventos.map((e) => {
              const at = parseServerDate(e.ts);
              return (
                <li key={e.id} className="flex items-start gap-2">
                  <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-pill ${LEVEL_DOT[e.nivel_despues]}`} />
                  <span className="min-w-0 flex-1 text-body-sm text-ink-muted">{e.detalle ?? e.clave}</span>
                  <span className="nd-caption shrink-0 text-ink-disabled">{at ? formatAgo(at, now) : ''}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Decimal GB, the unit Atalaya itself uses. */
function gb(bytes: number): string {
  return (bytes / 1e9).toFixed(bytes >= 100e9 ? 0 : 1);
}
