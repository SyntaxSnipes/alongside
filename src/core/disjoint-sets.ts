/**
 * Union-find (disjoint sets) over string ids, used to group edges into connected components.
 * union(a, b) joins the groups of a and b; find(a) names a's group. Path compression keeps
 * later finds fast.
 */
export class DisjointSets {
  private parent = new Map<string, string>();

  /** Representative of a's set. Walks up to the root, then points every visited node straight at it. */
  find(a: string): string {
    if (!this.parent.has(a)) {
      this.parent.set(a, a);
      return a;
    }
    let root = a;
    while (this.parent.get(root) !== root) root = this.parent.get(root)!;
    let cur = a;
    while (cur !== root) {
      const next = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}
