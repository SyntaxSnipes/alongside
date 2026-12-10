import { readBlocks, type PersonalBlocks } from '../core/personal-blocks';

// Paths this person marked "Blocked here", kept in this browser only (localStorage), one list per
// site. Nothing is sent anywhere; clearing the browser's site data removes them.

const key = (siteId: string) => `butterflynav:blocked:${siteId}`;

export function loadBlocks(siteId: string): PersonalBlocks {
  try {
    const raw = localStorage.getItem(key(siteId));
    return readBlocks(raw === null ? null : JSON.parse(raw), siteId);
  } catch {
    return readBlocks(null, siteId);
  }
}

export function saveBlocks(file: PersonalBlocks): void {
  try {
    if (file.blocks.length === 0) localStorage.removeItem(key(file.siteId));
    else localStorage.setItem(key(file.siteId), JSON.stringify(file));
  } catch {
    // Storage full or disabled: the block still applies until the page is closed.
  }
}
