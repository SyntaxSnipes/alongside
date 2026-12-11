import { imageryKey } from '../core/tiles';

// The Esri API key for the optional satellite layer, set at build time (VITE_ESRI_KEY, e.g. in
// .env.local, which git ignores). Vite writes it into the built JavaScript, so anyone using the
// app can read it: restrict the key to the app's address and to basemap access in the Esri
// dashboard. Without a key the layer is not offered at all.
export const ESRI_KEY: string | null = imageryKey(import.meta.env['VITE_ESRI_KEY'] as string | undefined);
