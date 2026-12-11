import { useEffect, useState } from 'react';

/**
 * Colour theme. Light is the default whatever the device says (the design's lavender theme);
 * dark is a choice, and "device" follows the phone's or computer's setting. The choice is
 * stored on this device only. Applied as data-theme on <html>, which tokens.css reads.
 */
export type ThemeChoice = 'light' | 'dark' | 'device';
export const THEME_KEY = 'alongside:theme';
export const THEME_LABEL: Record<ThemeChoice, string> = { light: 'Light (default)', dark: 'Dark', device: 'Match this device' };

const deviceDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;

export function loadTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'dark' || v === 'device' ? v : 'light';
  } catch {
    return 'light'; // storage blocked: use the default
  }
}

export function applyTheme(choice: ThemeChoice): void {
  const dark = choice === 'dark' || (choice === 'device' && deviceDark());
  document.documentElement.dataset['theme'] = dark ? 'dark' : 'light';
}

export function useTheme(): [ThemeChoice, (c: ThemeChoice) => void] {
  const [choice, setChoice] = useState<ThemeChoice>(loadTheme);
  useEffect(() => {
    applyTheme(choice);
    if (choice !== 'device' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => applyTheme('device');
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [choice]);
  const set = (c: ThemeChoice) => {
    try {
      localStorage.setItem(THEME_KEY, c);
    } catch {
      /* the choice still applies for this visit */
    }
    setChoice(c);
  };
  return [choice, set];
}
