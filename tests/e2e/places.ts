import { expect, type Page } from '@playwright/test';

/**
 * Choose a place in the route page's Start or Destination combobox the way a person would: type
 * its name, then pick the option. `option` is the option's accessible name, "Name (category)".
 */
export async function choosePlace(page: Page, label: 'Start' | 'Destination', option: string): Promise<void> {
  const box = page.getByRole('combobox', { name: label, exact: true });
  const name = option.replace(/ \([^)]*\)$/, '');
  await box.fill(name);
  await page.getByRole('listbox', { name: label, exact: true }).getByRole('option', { name: option, exact: true }).click();
  await expect(box).toHaveValue(name);
  await expect(box).toHaveAttribute('aria-expanded', 'false');
}
