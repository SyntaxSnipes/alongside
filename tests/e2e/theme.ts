import type { Page } from '@playwright/test';

/**
 * Show the app in a colour scheme. Light is the default whatever the device says, so dark needs
 * the reader's choice (stored as alongside:theme), as well as the device setting for anything
 * that follows it. Call before page.goto.
 */
export async function useScheme(page: Page, scheme: 'light' | 'dark'): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme });
  await page.addInitScript((s) => localStorage.setItem('alongside:theme', s), scheme);
}
