import type { Page } from '@playwright/test';

/** Pixels of the map canvas within a few levels of a colour (the canvas screenshot, decoded in the page). */
export async function pixelsNear(page: Page, hex: string): Promise<number> {
  const png = await page.locator('.geo-map canvas').first().screenshot();
  return page.evaluate(
    async ([b64, h]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      const [r, gr, b] = [1, 3, 5].map((i) => parseInt(h!.slice(i, i + 2), 16));
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i]! - r!) < 14 && Math.abs(d[i + 1]! - gr!) < 14 && Math.abs(d[i + 2]! - b!) < 14) n++;
      return n;
    },
    [png.toString('base64'), hex] as const,
  );
}

/** The route colour of the current theme. */
export const routeColour = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary-route').trim());
