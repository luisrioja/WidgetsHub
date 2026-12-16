import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import WidgetPanel from '../components/WidgetPanel';
import { Icon, Segmented } from '../components/ui';
import SourceGate, { Picker, SourceSettings } from '../components/sources/SourceGate';
import { useWidgetStore } from '../lib/widgetStore';
import { readState, writeState } from '../lib/syncStorage';
import { appLink, sourceGet, sourceUrl, useSources } from '../lib/sources';
import { useSourceData } from '../lib/useSourceData';

export const title = 'Traffic Cams';
export const defaultSize = { cols: 2, rows: 1 };

/* ============================================================
   Model — CamMapTracker's GET /api/widget/cameras|favorites
   ============================================================ */

interface Pin {
  id: string;
  name: string;
  lat: number;
  lng: number;
  road: string | null;
  favorite: boolean;
}

interface InView {
  total: number;
  shown: number;
  truncated: boolean;
  cameras: Pin[];
}

type Layer = 'base' | 'ortho';

interface MapSettings {
  lat: number;
  lng: number;
  zoom: number;
  layer: Layer;
}

const STORAGE_KEY = 'widgethub-cammap';
const SPAIN: MapSettings = { lat: 40.2, lng: -3.7, zoom: 6, layer: 'base' };
/** A widget-sized map reads well with fewer pins than the full app. */
const MAX_PINS = 60;
const IDLE_MS = 400;
const IMAGE_REFRESH_MS = 60_000;

// Tiles from the Spanish IGN, the same as CamMapTracker: no key, road kilometre
// points drawn in. PNOA orthophoto as the alternative.
const IGN_ATTRIBUTION =
  '&copy; <a href="https://www.ign.es" target="_blank" rel="noopener">Instituto Geográfico Nacional</a>';
const wmts = (service: string, layer: string) =>
  `https://www.ign.es/wmts/${service}?request=GetTile&service=WMTS&VERSION=1.0.0` +
  `&Layer=${layer}&Style=default&Format=image/jpeg&TileMatrixSet=GoogleMapsCompatible` +
  '&TileMatrix={z}&TileRow={y}&TileCol={x}';
const TILES: Record<Layer, { url: string; attribution: string }> = {
  base: { url: wmts('ign-base', 'IGNBaseTodo'), attribution: IGN_ATTRIBUTION },
  ortho: { url: wmts('pnoa-ma', 'OI.OrthoimageCoverage'), attribution: `${IGN_ATTRIBUTION} · PNOA` },
};

function loadSettings(): MapSettings {
  return { ...SPAIN, ...readState<Partial<MapSettings>>(STORAGE_KEY, {}) };
}

/* ============================================================
   Component
   ============================================================ */

export default function CamarasMapa() {
  const hideWidget = useWidgetStore((s) => s.hideWidget);
  const source = useSources((s) => s.sources.cammaptracker);
  const [settings, setSettings] = useState<MapSettings>(loadSettings);
  const [selected, setSelected] = useState<Pin | null>(null);
  const [flyTo, setFlyTo] = useState<Pin | null>(null);

  const update = useCallback((partial: Partial<MapSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...partial };
      writeState(STORAGE_KEY, next);
      return next;
    });
  }, []);

  const favorites = useSourceData<{ items: Pin[] }>('cammaptracker', 'favorites');
  const favs = favorites.data?.items ?? [];

  return (
    <WidgetPanel
      title="Traffic Cams"
      onHide={() => hideWidget('CamarasMapa')}
      href={appLink(source, selected ? `/?camara=${encodeURIComponent(selected.id)}` : '/')}
      settingsContent={
        <>
          <div>
            <p className="nd-label mb-2">Base map</p>
            <Segmented
              label="Base map"
              value={settings.layer}
              options={[
                { value: 'base', label: 'Map' },
                { value: 'ortho', label: 'Photo' },
              ]}
              onChange={(layer) => update({ layer })}
            />
          </div>
          <SourceSettings source="cammaptracker" />
        </>
      }
    >
      <SourceGate source="cammaptracker">
        <div className="flex flex-1 flex-col gap-4">
          {favs.length > 0 && (
            <Picker
              label="Go to a favourite"
              value={null}
              options={favs.map((f) => ({ value: f.id, label: f.road ? `${f.name} · ${f.road}` : f.name }))}
              onChange={(id) => {
                const fav = favs.find((f) => f.id === id);
                if (fav) {
                  // A fresh object, so picking the same favourite twice still flies there.
                  setFlyTo({ ...fav });
                  setSelected(fav);
                }
              }}
            />
          )}
          <CameraMap
            settings={settings}
            onMove={update}
            onSelect={setSelected}
            flyTo={flyTo}
            selectedId={selected?.id ?? null}
          />
          {selected && (
            <CameraCard
              key={selected.id}
              pin={selected}
              href={appLink(source, `/?camara=${encodeURIComponent(selected.id)}`)}
              onClose={() => setSelected(null)}
            />
          )}
        </div>
      </SourceGate>
    </WidgetPanel>
  );
}

/* ============================================================
   Map
   ============================================================ */

function CameraMap({
  settings,
  onMove,
  onSelect,
  flyTo,
  selectedId,
}: {
  settings: MapSettings;
  onMove: (partial: Partial<MapSettings>) => void;
  onSelect: (pin: Pin) => void;
  flyTo: Pin | null;
  selectedId: string | null;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tilesRef = useRef<L.TileLayer | null>(null);
  const pinsRef = useRef<L.LayerGroup | null>(null);
  const pinsById = useRef(new Map<string, { marker: L.CircleMarker; pin: Pin }>());
  const selectedRef = useRef<string | null>(selectedId);
  const handlers = useRef({ onMove, onSelect });
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    handlers.current = { onMove, onSelect };
  }, [onMove, onSelect]);

  // Pins: hollow, favourites filled; the selected one in the accent.
  const styleFor = useCallback((pin: Pin): L.CircleMarkerOptions => {
    const ink = getComputedStyle(document.documentElement).getPropertyValue('--color-ink-display').trim() || '#fff';
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim() || '#d71921';
    const chosen = pin.id === selectedRef.current;
    return {
      radius: chosen ? 8 : 6,
      weight: 2,
      color: chosen ? accent : ink,
      fillColor: chosen ? accent : ink,
      fillOpacity: chosen ? 0.9 : pin.favorite ? 0.85 : 0.15,
    };
  }, []);

  // Create the map once. Leaflet owns this DOM node from here on.
  useEffect(() => {
    if (!container.current || mapRef.current) return;
    const initial = loadSettings();
    const map = L.map(container.current, {
      zoomControl: true,
      attributionControl: true,
      minZoom: 5,
      maxZoom: 18,
      maxBounds: [
        [25, -25],
        [47, 8],
      ],
      maxBoundsViscosity: 0.6,
      // The page scrolls past the map; the wheel only zooms once the map is clicked.
      scrollWheelZoom: false,
    }).setView([initial.lat, initial.lng], initial.zoom);
    map.zoomControl.setPosition('bottomright');
    map.attributionControl.setPrefix(false);
    pinsRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    map.on('click focus', () => map.scrollWheelZoom.enable());
    map.on('mouseout blur', () => map.scrollWheelZoom.disable());

    let timer = 0;
    let controller: AbortController | null = null;

    const load = async () => {
      controller?.abort();
      controller = new AbortController();
      const mine = controller;
      const b = map.getBounds();
      const bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((n) => n.toFixed(5)).join(',');
      try {
        const data = await sourceGet<InView>('cammaptracker', 'cameras', { bbox, limit: MAX_PINS });
        if (mine.signal.aborted || !pinsRef.current) return;
        pinsRef.current.clearLayers();
        pinsById.current.clear();
        for (const pin of data.cameras) {
          const marker = L.circleMarker([pin.lat, pin.lng], styleFor(pin))
            .bindTooltip(pin.name, { direction: 'top', offset: [0, -6] })
            .on('click', () => handlers.current.onSelect(pin));
          marker.addTo(pinsRef.current);
          pinsById.current.set(pin.id, { marker, pin });
        }
        setStatus(
          data.total === 0
            ? 'No cameras here'
            : data.truncated
              ? `${data.shown} of ${data.total} cameras · zoom in for more`
              : `${data.total} ${data.total === 1 ? 'camera' : 'cameras'}`,
        );
      } catch (err) {
        if (!mine.signal.aborted) setStatus(err instanceof Error ? err.message : String(err));
      }
    };

    map.on('movestart zoomstart', () => {
      window.clearTimeout(timer);
      controller?.abort();
    });
    map.on('moveend', () => {
      const c = map.getCenter();
      handlers.current.onMove({ lat: +c.lat.toFixed(5), lng: +c.lng.toFixed(5), zoom: map.getZoom() });
      window.clearTimeout(timer);
      timer = window.setTimeout(load, IDLE_MS);
    });
    void load();

    // The grid reflows when widgets move or the window resizes.
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(container.current);

    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
      controller?.abort();
      map.remove();
      mapRef.current = null;
      tilesRef.current = null;
      pinsRef.current = null;
    };
  }, [styleFor]);

  // Base layer.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    tilesRef.current?.remove();
    const t = TILES[settings.layer];
    tilesRef.current = L.tileLayer(t.url, {
      maxZoom: 19,
      maxNativeZoom: 19,
      attribution: t.attribution,
      className: settings.layer === 'base' ? 'nd-map-tiles' : '',
    }).addTo(map);
  }, [settings.layer]);

  // Selection highlight.
  useEffect(() => {
    selectedRef.current = selectedId;
    for (const { marker, pin } of pinsById.current.values()) marker.setStyle(styleFor(pin));
  }, [selectedId, styleFor]);

  useEffect(() => {
    if (flyTo && mapRef.current) mapRef.current.setView([flyTo.lat, flyTo.lng], Math.max(mapRef.current.getZoom(), 14));
  }, [flyTo]);

  return (
    <div>
      <div
        ref={container}
        className="nd-map h-[340px] w-full overflow-hidden rounded-control border border-line"
        aria-label="Traffic camera map"
      />
      {status && <p className="nd-caption mt-2 text-ink-disabled">{status}</p>}
    </div>
  );
}

/* ============================================================
   Selected camera
   ============================================================ */

function CameraCard({ pin, href, onClose }: { pin: Pin; href?: string; onClose: () => void }) {
  const [stamp, setStamp] = useState(() => Date.now());
  const [failed, setFailed] = useState(false);

  // The live image refreshes every minute; the app caches it for 60 s anyway.
  // Keyed by camera in the parent, so a new camera starts with a fresh card.
  useEffect(() => {
    const id = window.setInterval(() => setStamp(Date.now()), IMAGE_REFRESH_MS);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-body-sm text-ink-display">{pin.name}</p>
          {pin.road && <p className="nd-caption text-ink-disabled">{pin.road}</p>}
        </div>
        {href && (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            title="Open in CamMapTracker"
            aria-label="Open in CamMapTracker"
            className="flex h-8 w-8 items-center justify-center text-ink-disabled hover:text-ink-display"
          >
            <Icon name="external" size={16} />
          </a>
        )}
        <button
          onClick={onClose}
          aria-label="Close camera"
          className="flex h-8 w-8 items-center justify-center text-ink-disabled hover:text-ink-display"
        >
          <Icon name="close" size={16} />
        </button>
      </div>
      {failed ? (
        <p className="nd-caption text-accent">[The camera is not answering]</p>
      ) : (
        <img
          key={`${pin.id}-${stamp}`}
          src={sourceUrl('cammaptracker', `cameras/${encodeURIComponent(pin.id)}/image`, { t: stamp })}
          alt={`Live image of ${pin.name}`}
          onError={() => setFailed(true)}
          className="max-h-[360px] w-full rounded-control border border-line bg-surface-raised object-contain"
        />
      )}
    </div>
  );
}
