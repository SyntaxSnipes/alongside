import * as z from 'zod';
import { addObservation, nextRecordId } from './audit-entry';
import { barrierTypeInfo } from './barrier-types';
import type { Step } from './directions';
import type { MetricsContext } from './metrics';
import { AuditFile, BarrierObservation, BarrierType, formatZodError } from './schema';

// "Blocked here" on the route page. Two separate things happen, on purpose:
//  1. A personal block: the step's path segments are avoided in this person's routes, on this
//     device only. It never changes the site pack or any figure on the owner dashboard.
//  2. Optionally, a user report: an audit record (estimated, basis user_report) that the team
//     reviews and imports like any other record. Only then can it change the figures.

export const PersonalBlock = z.object({
  id: z.string().min(1),
  edgeIds: z.array(z.string().min(1)).min(1),
  /** The step's words when it was marked, so the list can say which path it was. */
  description: z.string(),
  createdAt: z.string(),
  /** The audit record saved for it, if the person chose to report it. */
  reportId: z.string().optional(),
});
export type PersonalBlock = z.infer<typeof PersonalBlock>;

export const PersonalBlocks = z.object({
  kind: z.literal('butterflynav-personal-blocks'),
  siteId: z.string().min(1),
  blocks: z.array(PersonalBlock),
});
export type PersonalBlocks = z.infer<typeof PersonalBlocks>;

export const emptyBlocks = (siteId: string): PersonalBlocks => ({ kind: 'butterflynav-personal-blocks', siteId, blocks: [] });

/** Stored blocks for a site; anything unreadable or for another site gives an empty list. */
export function readBlocks(json: unknown, siteId: string): PersonalBlocks {
  const r = PersonalBlocks.safeParse(json);
  return r.success && r.data.siteId === siteId ? r.data : emptyBlocks(siteId);
}

/** The step "Blocked here" was pressed on, as a block. Every path segment of the step is blocked. */
export function blockFromStep(step: Step, stepNumber: number, createdAt: string): PersonalBlock {
  return { id: `${createdAt}#${step.edgeIds.join('+')}`, edgeIds: [...step.edgeIds], description: `Step ${stepNumber}: ${step.text}`, createdAt };
}

/** Adds a block; one covering exactly the same segments replaces the older one. */
export function addBlock(file: PersonalBlocks, block: PersonalBlock): PersonalBlocks {
  const same = (b: PersonalBlock) => b.edgeIds.length === block.edgeIds.length && b.edgeIds.every((id, i) => id === block.edgeIds[i]);
  return { ...file, blocks: [...file.blocks.filter((b) => !same(b)), block] };
}

export function removeBlock(file: PersonalBlocks, id: string): PersonalBlocks {
  return { ...file, blocks: file.blocks.filter((b) => b.id !== id) };
}

export function setReportId(file: PersonalBlocks, id: string, reportId: string): PersonalBlocks {
  return { ...file, blocks: file.blocks.map((b) => (b.id === id ? { ...b, reportId } : b)) };
}

export function blockedEdgeIds(file: PersonalBlocks): Set<string> {
  return new Set(file.blocks.flatMap((b) => b.edgeIds));
}

/** Record ids of user reports use these letters in place of auditor initials. */
export const USER_REPORT_AUDITOR = 'USR';

export interface UserReportInput {
  type: BarrierType | '';
  notes: string;
  step: Step;
  stepNumber: number;
  /** YYYY-MM-DD, local date on the device. */
  date: string;
  provenance: 'audit' | 'simulated';
}

export type UserReportResult = { ok: true; file: AuditFile; record: BarrierObservation } | { ok: false; field: 'type' | 'notes'; message: string };

/**
 * The obstacle as an audit record: estimated, basis user_report. The person only said it is
 * somewhere along the step, so the record is placed at the step's start with an accuracy of the
 * step's length (and its end too, for barrier types that are stretches), and says so in words.
 */
export function addUserReport(ctx: MetricsContext, audit: AuditFile, input: UserReportInput): UserReportResult {
  if (input.type === '') return { ok: false, field: 'type', message: 'Choose what kind of obstacle it is.' };
  const info = barrierTypeInfo(input.type);
  if (info.notesRequired && input.notes.trim() === '') return { ok: false, field: 'notes', message: `"${info.label}" needs a few words saying what it is.` };

  const node = (id: string) => ctx.g.nodes[ctx.g.nodeIndex.get(id)!]!;
  const a = node(input.step.atNodeId);
  const b = node(input.step.endNodeId);
  const id = nextRecordId(audit, USER_REPORT_AUDITOR);
  const parsed = BarrierObservation.safeParse({
    id,
    type: input.type,
    notes: input.notes.trim(),
    location: {
      from: { lat: a.lat, lon: a.lon, accuracyM: Math.ceil(input.step.distanceM) },
      ...(info.where !== 'point' && b.id !== a.id && { to: { lat: b.lat, lon: b.lon } }),
      note: `Reported in Alongside as somewhere along step ${input.stepNumber}: "${input.step.text}" The point is the start of that step.`,
      method: 'manual',
    },
    measured: {},
    recorded: { date: input.date, auditor: USER_REPORT_AUDITOR },
    verification: { status: 'estimated', basis: 'user_report', note: 'Reported by a user of the route page; not checked by the team.' },
    provenance: input.provenance,
    ...(input.step.edgeIds[0] !== undefined && { edgeIdHint: input.step.edgeIds[0] }),
  });
  if (!parsed.success) return { ok: false, field: 'type', message: formatZodError(parsed.error) };
  return { ok: true, file: addObservation(audit, parsed.data), record: parsed.data };
}
