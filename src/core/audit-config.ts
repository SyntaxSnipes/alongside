// Method parameters for handling audit records. Both are placeholders, not taken from any
// source: they are starting guesses to be tuned after the first walk (docs/OPEN_QUESTIONS.md).

export const AUDIT_DEFAULTS = {
  /** A recorded point further than this from every path is flagged ("check the coordinates"). */
  maxSnapM: { value: 25, source: 'placeholder: unsourced' },
  /** Two observations of the same type closer than this are listed as possible duplicates. */
  duplicateRadiusM: { value: 10, source: 'placeholder: unsourced' },
  /** A stretch whose path is longer than this × the straight-line distance probably bent (record it as two rows). */
  bentStretchRatio: { value: 2, source: 'placeholder: unsourced' },
} as const;
