// Web Mercator tile maths for the optional satellite layer (pure). The layer is online only:
// tiles are never put in the offline cache (Esri's terms say the layer is not for offline export).

export const ESRI_IMAGERY = {
  /**
   * Tile URL with the API key as `token`. This host answers "Token Required." without one (checked
   * 2026-12-11). No Esri page read so far documents this template for API keys: see OPEN_QUESTIONS.
   */
  url: (z: number, x: number, y: number, key: string) =>
    `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}?token=${encodeURIComponent(key)}`,
  /** The same URL as a MapLibre tile template ({z}/{y}/{x} filled in by the map). */
  template: (key: string) =>
    `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(key)}`,
  /** The service's own copyright text (its MapServer description, read 2026-12-11). */
  attribution: 'Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community',
  minZoom: 15,
  maxZoom: 19,
} as const;

/** The imagery API key from the build's environment, or null when none is set (the layer is then not offered). */
export function imageryKey(raw: string | undefined): string | null {
  const k = raw?.trim();
  return k ? k : null;
}

const RAD = Math.PI / 180;

/** Fractional tile coordinates of a point at zoom z. */
export function tileXY(lat: number, lon: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const y = ((1 - Math.log(Math.tan(lat * RAD) + 1 / Math.cos(lat * RAD)) / Math.PI) / 2) * n;
  return { x, y };
}

/** The latitude/longitude box a tile covers. */
export function tileBounds(x: number, y: number, z: number): { north: number; south: number; west: number; east: number } {
  const n = 2 ** z;
  const lat = (ty: number) => Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) / RAD;
  return { north: lat(y), south: lat(y + 1), west: (x / n) * 360 - 180, east: ((x + 1) / n) * 360 - 180 };
}

/** Zoom whose tile pixels are closest to the screen's metres per pixel, within the layer's range. */
export function chooseZoom(viewWidthM: number, screenWidthPx: number, lat: number): number {
  const mpp = viewWidthM / Math.max(1, screenWidthPx);
  const z = Math.round(Math.log2((156_543.034 * Math.cos(lat * RAD)) / mpp));
  return Math.max(ESRI_IMAGERY.minZoom, Math.min(ESRI_IMAGERY.maxZoom, z));
}

/** Tiles covering a latitude/longitude box, at most maxTiles (zooming out until they fit). */
export function tilesFor(box: { north: number; south: number; west: number; east: number }, z: number, maxTiles = 36): { z: number; x: number; y: number }[] {
  for (let zz = z; zz >= ESRI_IMAGERY.minZoom; zz--) {
    const a = tileXY(box.north, box.west, zz);
    const b = tileXY(box.south, box.east, zz);
    const x0 = Math.floor(a.x);
    const x1 = Math.floor(b.x);
    const y0 = Math.floor(a.y);
    const y1 = Math.floor(b.y);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > maxTiles && zz > ESRI_IMAGERY.minZoom) continue;
    const out: { z: number; x: number; y: number }[] = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ z: zz, x, y });
    return out.slice(0, maxTiles);
  }
  return [];
}
