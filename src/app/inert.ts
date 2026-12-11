/**
 * Make everything on the page except `el` inert, as a modal dialog does: keyboard focus and
 * screen readers then stay inside `el` (a full-screen map, or live navigation covering the page).
 * Walks from `el` up to <body> and marks each ancestor's other children. Returns the undo, which
 * clears only what this call set.
 */
export function inertOthers(el: HTMLElement): () => void {
  const changed: HTMLElement[] = [];
  for (let node: HTMLElement = el; node !== document.body && node.parentElement; node = node.parentElement) {
    for (const sib of Array.from(node.parentElement.children)) {
      if (sib === node || !(sib instanceof HTMLElement) || sib.inert || sib.tagName === 'SCRIPT') continue;
      sib.inert = true;
      changed.push(sib);
    }
  }
  return () => {
    for (const s of changed) s.inert = false;
  };
}
