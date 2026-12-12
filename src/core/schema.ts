import * as z from 'zod';
import { PACK_SCHEMA_VERSION } from './version';

// Every file Alongside reads is validated against one of these schemas.
// Tag value lists follow the OSM wiki pages read on 2026-12-10 (see docs/DECISIONS.md).

// ---------------------------------------------------------------- shared

export const Id = z.string().min(1);
export const IsoDate = z.iso.date();
export const Lat = z.number().min(-90).max(90);
export const Lon = z.number().min(-180).max(180);
export const LatLon = z.object({ lat: Lat, lon: Lon });
export const ProfileId = z.enum(['wheelchair', 'blv']);
export type ProfileId = z.infer<typeof ProfileId>;

/** Where an attribute value came from. */
export const AttrSource = z.enum(['osm', 'audit', 'manual', 'simulated']);
/** Where a record came from. */
export const Provenance = z.enum(['audit', 'osm', 'simulated']);
export type Provenance = z.infer<typeof Provenance>;
/** Key into data/sources.md, or the literal "placeholder: unsourced". */
export const SourceKey = z.string().min(1);

export const BBox = z
  .object({ south: Lat, west: Lon, north: Lat, east: Lon })
  .refine((b) => b.south < b.north && b.west < b.east, 'bbox must have south < north and west < east');
export type BBox = z.infer<typeof BBox>;

/** A value plus where it came from. A missing attribute means "unknown". */
export const Sourced = <T extends z.ZodType>(value: T) =>
  z.object({ value, source: AttrSource, checkedAt: IsoDate.optional() });

// ---------------------------------------------------------------- OSM-derived attribute values

/** Key:kerb. flush ~0 cm, lowered ≲3 cm, raised >3 cm, rolled = not passable by wheelchair, yes = type unknown. */
export const Kerb = z.enum(['flush', 'lowered', 'no', 'raised', 'rolled', 'yes']);
/** Key:tactile_paving. partial is a specific form of incorrect (e.g. one side only). */
export const TactilePaving = z.enum(['yes', 'no', 'incorrect', 'partial', 'contrasted', 'primitive']);
export type TactilePaving = z.infer<typeof TactilePaving>;
/** Key:smoothness, best to worst. */
export const Smoothness = z.enum([
  'excellent', 'good', 'intermediate', 'bad', 'very_bad', 'horrible', 'very_horrible', 'impassable',
]);
/** Key:wheelchair. No default: a missing tag means unknown, not accessible. */
export const WheelchairTag = z.enum(['yes', 'limited', 'no', 'designated']);
/** Key:traffic_signals:sound. locate = only helps find the pole; walk = only signals when to walk. */
export const AudibleSignal = z.enum(['yes', 'no', 'locate', 'walk']);
/**
 * Crossing, normalised from crossing:signals / crossing:markings (current tags) and the deprecated
 * crossing=traffic_signals|uncontrolled|marked|unmarked|zebra values.
 */
export const CrossingInfo = z.object({
  kind: z.enum(['crossing', 'informal', 'no']),
  signals: z.boolean().optional(),
  markings: z.string().optional(),
});
export type CrossingInfo = z.infer<typeof CrossingInfo>;

// ---------------------------------------------------------------- graph

export const NodeAttrs = z.object({
  kerb: Sourced(Kerb).optional(),
  kerbHeightM: Sourced(z.number().nonnegative()).optional(),
  tactilePaving: Sourced(TactilePaving).optional(),
  crossing: Sourced(CrossingInfo).optional(),
  audibleSignal: Sourced(AudibleSignal).optional(),
  /** Raw barrier=* value on the node (gate, bollard, kerb, …). */
  barrier: Sourced(z.string()).optional(),
});
export type NodeAttrs = z.infer<typeof NodeAttrs>;

export const NodeKind = z.enum(['junction', 'entrance', 'place', 'crossing_point']);

export const GraphNode = z.object({
  id: Id,
  lat: Lat,
  lon: Lon,
  /** Metres east of the projection origin. */
  x: z.number(),
  /** Metres north of the projection origin. */
  y: z.number(),
  name: z.string().optional(),
  kind: NodeKind,
  osmId: z.number().int().optional(),
  osmTags: z.record(z.string(), z.string()).default({}),
  attrs: NodeAttrs.default({}),
});
export type GraphNode = z.infer<typeof GraphNode>;

export const EdgeKind = z.enum([
  'footway', 'path', 'steps', 'crossing', 'service_road', 'road', 'pedestrian', 'ramp', 'other',
]);
export type EdgeKind = z.infer<typeof EdgeKind>;

export const EdgeAttrs = z.object({
  surface: Sourced(z.string()).optional(),
  smoothness: Sourced(Smoothness).optional(),
  widthM: Sourced(z.number().positive()).optional(),
  /** Signed: positive = uphill from `from` to `to`. */
  inclinePct: Sourced(z.number()).optional(),
  wheelchair: Sourced(WheelchairTag).optional(),
  tactilePaving: Sourced(TactilePaving).optional(),
  crossing: Sourced(CrossingInfo).optional(),
  audibleSignal: Sourced(AudibleSignal).optional(),
  ramp: Sourced(z.boolean()).optional(),
  rampWheelchair: Sourced(z.boolean()).optional(),
  handrail: Sourced(z.boolean()).optional(),
  stepCount: Sourced(z.number().int().positive()).optional(),
});
export type EdgeAttrs = z.infer<typeof EdgeAttrs>;

export const LonLatPoint = z.tuple([Lon, Lat]);

export const GraphEdge = z.object({
  /** Stable: "osm:w<way>:n<a>-n<b>" (suffix ":2"… if repeated) or "man:<id>". */
  id: Id,
  from: Id,
  to: Id,
  lengthM: z.number().positive(),
  /** [lon, lat] points, GeoJSON order, including both end nodes. */
  geometry: z.array(LonLatPoint).min(2),
  kind: EdgeKind,
  osmWayId: z.number().int().optional(),
  osmTags: z.record(z.string(), z.string()).default({}),
  attrs: EdgeAttrs.default({}),
});
export type GraphEdge = z.infer<typeof GraphEdge>;

export const Projection = z.object({
  method: z.literal('equirectangular'),
  originLat: Lat,
  originLon: Lon,
});
export type Projection = z.infer<typeof Projection>;

export const OsmMeta = z.object({
  extractTimestamp: z.string(),
  attribution: z.literal('© OpenStreetMap contributors'),
  license: z.literal('ODbL-1.0'),
});

/** Output of scripts/import-osm.ts: facts from OSM only, no barriers or interpretation. */
export const GraphFile = z
  .object({
    kind: z.literal('butterflynav-graph'),
    schemaVersion: z.literal(PACK_SCHEMA_VERSION),
    meta: z.object({
      siteId: z.string().regex(/^[a-z0-9-]+$/),
      areaName: z.string().min(1),
      bbox: BBox,
      projection: Projection,
      /** null for a simulated graph that does not come from OpenStreetMap. */
      osm: OsmMeta.nullable(),
      importedAt: z.string(),
      rawFile: z.string(),
    }),
    nodes: z.array(GraphNode),
    edges: z.array(GraphEdge),
  })
  .superRefine((g, ctx) => {
    const nodeIds = new Set<string>();
    g.nodes.forEach((n, i) => {
      if (nodeIds.has(n.id)) ctx.addIssue({ code: 'custom', path: ['nodes', i, 'id'], message: `duplicate node id "${n.id}"` });
      nodeIds.add(n.id);
    });
    const edgeIds = new Set<string>();
    g.edges.forEach((e, i) => {
      if (edgeIds.has(e.id)) ctx.addIssue({ code: 'custom', path: ['edges', i, 'id'], message: `duplicate edge id "${e.id}"` });
      edgeIds.add(e.id);
      for (const end of ['from', 'to'] as const) {
        if (!nodeIds.has(e[end])) {
          ctx.addIssue({ code: 'custom', path: ['edges', i, end], message: `no node "${e[end]}"` });
        }
      }
    });
  });
export type GraphFile = z.infer<typeof GraphFile>;

// ---------------------------------------------------------------- barriers and audit

export const BarrierType = z.enum([
  'kerb_not_dropped', 'dropped_kerb_no_tactile', 'steps_no_ramp', 'slope_steep', 'broken_paving',
  'narrow_or_obstruction', 'head_height_obstruction', 'signal_no_audible', 'uncontrolled_crossing',
  'no_shoreline', 'tactile_missing_or_damaged', 'closure', 'other',
]);
export type BarrierType = z.infer<typeof BarrierType>;

/**
 * Named penalty sizes. The numbers live in ProfilesConfig.penaltyLevels: metres added for a
 * point barrier, a length multiplier for a stretch barrier (docs/DECISIONS.md, M2 profiles).
 */
export const PenaltyLevel = z.enum(['low', 'medium', 'high']);
export type PenaltyLevel = z.infer<typeof PenaltyLevel>;

export const Effect = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('block') }),
  z.object({ kind: z.literal('penalty'), level: PenaltyLevel }),
  z.object({ kind: z.literal('none') }),
]);
export type Effect = z.infer<typeof Effect>;

const AuditorInitials = z.string().regex(/^[A-Z]{2,4}$/, 'auditor initials: 2 to 4 capital letters');

/**
 * What an estimate rests on. desk_audit = judged away from the site from street-level or aerial imagery
 * and the team's memory (docs/AUDIT_GUIDE.md); imagery and memory are the single-source forms.
 * user_report = a user pressed "Blocked here" on a route step: located only to that step,
 * to be reviewed by the team before it counts (docs/METHOD.md).
 * illustrative_demo = invented for the demo site pack only (src/core/demo-pack.ts); audits cannot use it.
 */
export const EstimateBasis = z.enum(['osm_tags', 'desk_audit', 'imagery', 'memory', 'user_report', 'illustrative_demo', 'other']);
export type EstimateBasis = z.infer<typeof EstimateBasis>;

export const Verification = z.discriminatedUnion('status', [
  z.object({ status: z.literal('verified'), date: IsoDate, auditor: AuditorInitials }),
  z.object({
    status: z.literal('estimated'),
    basis: EstimateBasis,
    note: z.string().optional(),
  }),
  z.object({ status: z.literal('unknown') }),
]);

export const FixUnit = z.enum(['each', 'm', 'm2', 'lump_sum']);
export type FixUnit = z.infer<typeof FixUnit>;

/** Measurements an auditor can record (all optional; which apply depends on the barrier type). */
export const Measured = z.object({
  gradientPct: z.number().optional(),
  clearWidthCm: z.number().positive().optional(),
  /** Kerb height or headroom, depending on the barrier type. */
  heightCm: z.number().nonnegative().optional(),
  stepCount: z.number().int().positive().optional(),
  lengthM: z.number().positive().optional(),
});
export type Measured = z.infer<typeof Measured>;

/**
 * How coordinates were captured. gnss = the phone's location; manual = typed into the app's form;
 * csv = typed into a spreadsheet from a GPS reading; map_tap = chosen on the map; osm = from OSM.
 */
export const LocationMethod = z.enum(['gnss', 'map_tap', 'manual', 'csv', 'osm']);

export const BarrierPlacement = z.discriminatedUnion('kind', [
  /** A point on an edge, 0 = edge.from, 1 = edge.to. Paid once when the edge is used. */
  z.object({ kind: z.literal('edge_point'), edgeId: Id, t: z.number().min(0).max(1) }),
  /** A point at a graph node (e.g. an OSM crossing). Paid once when a route arrives at the node. */
  z.object({ kind: z.literal('node'), nodeId: Id }),
  /**
   * A stretch covering whole edges. resolved = false until the routing step has filled in the
   * edges between the two recorded ends; until then only the snapped end edges are listed.
   */
  z.object({ kind: z.literal('stretch'), edgeIds: z.array(Id).min(1), resolved: z.boolean() }),
]);
export type BarrierPlacement = z.infer<typeof BarrierPlacement>;

export const Barrier = z
  .object({
    id: Id,
    /** The audit observation (CSV record_id) this barrier came from; absent for OSM-derived barriers. */
    observationId: Id.optional(),
    type: BarrierType,
    notes: z.string().default(''),
    /** Where routing applies it. Point barriers add metres; stretch barriers multiply length. */
    at: BarrierPlacement,
    location: z.object({
      recorded: LatLon.extend({
        accuracyM: z.number().nonnegative().optional(),
        method: LocationMethod,
      }),
      /** Distance from the recorded point to the graph (0 for OSM-derived barriers). */
      snapDistanceM: z.number().nonnegative(),
    }),
    affects: z.record(ProfileId, Effect),
    affectsOverridden: z.boolean().default(false),
    measured: Measured.optional(),
    /** null = no capital fix (e.g. a temporary closure). */
    fix: z
      .object({
        description: z.string().min(1),
        unitCostKey: z.string().min(1),
        unit: FixUnit,
        quantity: z.number().positive(),
        /** True when the quantity could not be measured and 1 was used. */
        quantityAssumed: z.boolean(),
        /** null = no cost known yet: the fix is left out of ranking and shown as "needs a cost". */
        costAED: z.number().nonnegative().nullable(),
        costSource: SourceKey,
      })
      .nullable(),
    verification: Verification,
    provenance: Provenance,
    /** IndexedDB blob key. Photos are never embedded in a site pack. */
    photoRef: z.string().optional(),
  })
  .refine((b) => b.type !== 'other' || b.notes.trim().length > 0, {
    path: ['notes'],
    message: 'barrier type "other" needs notes',
  });
export type Barrier = z.infer<typeof Barrier>;

export const Aspect = z.enum([
  'steps', 'kerb', 'slope', 'surface', 'width', 'obstruction', 'head_height', 'crossing_signal', 'tactile', 'shoreline',
]);
export type Aspect = z.infer<typeof Aspect>;

/** "Checked, no barrier": distinguishes a walked segment from one nobody looked at. */
export const SegmentCheck = z.object({
  id: Id,
  edgeId: Id,
  aspects: z.array(Aspect).min(1),
  /** verified = checked on foot; estimated = checked away from the site (a desk audit): never makes a path verified. */
  status: z.enum(['verified', 'estimated']).default('verified'),
  basis: EstimateBasis.optional(),
  date: IsoDate,
  auditor: AuditorInitials,
  provenance: z.enum(['audit', 'simulated']),
  notes: z.string().optional(),
});
export type SegmentCheck = z.infer<typeof SegmentCheck>;

// ---------------------------------------------------------------- places and trips

/**
 * How sure the team is of a place's entrance coordinate (docs/aus-places-trips.json):
 * osm_node / osm_indoor come straight from OSM; the rest were assigned or estimated at a desk.
 */
export const CoordConfidence = z.enum([
  'osm_node', 'osm_indoor', 'osm_node_assigned', 'osm_building_no_door', 'approx_20m', 'approx_30m', 'approx_40m', 'unverified_100m',
]);
export type CoordConfidence = z.infer<typeof CoordConfidence>;

/**
 * Whether an entrance is step-free, and how we know: reported = the university says so and the
 * team has not checked; verified = the team checked it has no step; not_step_free = it has one.
 */
export const StepFreeEntrance = z.enum(['unknown', 'reported', 'verified', 'not_step_free']);
export type StepFreeEntrance = z.infer<typeof StepFreeEntrance>;

export const PlaceCategory = z.enum([
  'dorm', 'classroom', 'library', 'gate', 'bus_stop', 'parking', 'clinic', 'services', 'sports', 'prayer', 'other',
]);
export type PlaceCategory = z.infer<typeof PlaceCategory>;

/** Where a place's location came from: kept so the team can find and fix it later. */
const PlaceLocationInfo = {
  aka: z.array(z.string().min(1)).optional(),
  coordConfidence: CoordConfidence.optional(),
  source: z.string().min(1).optional(),
  note: z.string().min(1).optional(),
};

export const Place = z.object({
  id: Id,
  name: z.string().min(1),
  category: PlaceCategory,
  entrances: z
    .array(
      z.object({
        nodeId: Id,
        name: z.string().optional(),
        /** What the figures use: null = not known (unknown and reported both count as not known). */
        accessibleEntrance: z.boolean().nullable(),
        stepFreeEntrance: StepFreeEntrance.optional(),
        stepFreeSource: z.string().min(1).optional(),
      }),
    )
    .min(1),
  ...PlaceLocationInfo,
  provenance: Provenance,
});
export type Place = z.infer<typeof Place>;

export const Trip = z.object({
  id: Id,
  from: Id,
  to: Id,
  /** 1 = "one key trip". Use real counts only with a defensible source. */
  weight: z.number().positive().default(1),
  dailyEstimate: z
    .object({
      value: z.number().nonnegative(),
      source: SourceKey,
      provenance: z.enum(['counted', 'estimated', 'simulated']),
    })
    .optional(),
});
export type Trip = z.infer<typeof Trip>;

export const TripSet = z.object({ id: Id, name: z.string().min(1), tripIds: z.array(Id).min(1) });
export type TripSet = z.infer<typeof TripSet>;

/**
 * data/sites/<site>/places.json, written by the team: places with entrances given as coordinates
 * (build-pack snaps each to the nearest path node) or as a node id, plus trips and trip sets.
 */
export const PlacesFile = z.object({
  kind: z.literal('butterflynav-places'),
  siteId: z.string().regex(/^[a-z0-9-]+$/),
  /** Where the list came from, e.g. the team's researched file. */
  compiledFrom: z.object({ file: z.string().min(1), compiled: IsoDate, dataLicence: z.string().min(1) }).optional(),
  places: z.array(
    z.object({
      id: Id,
      name: z.string().min(1),
      category: PlaceCategory,
      entrances: z
        .array(
          z.union([
            LatLon.extend({ name: z.string().optional(), stepFreeEntrance: StepFreeEntrance, stepFreeSource: z.string().min(1).optional() }),
            z.object({ nodeId: Id, name: z.string().optional(), stepFreeEntrance: StepFreeEntrance, stepFreeSource: z.string().min(1).optional() }),
          ]),
        )
        .min(1),
      ...PlaceLocationInfo,
      provenance: Provenance,
    }),
  ),
  trips: z.array(Trip),
  tripSets: z.array(TripSet),
});
export type PlacesFile = z.infer<typeof PlacesFile>;

// ---------------------------------------------------------------- config

export const Threshold = z.object({ value: z.number(), unit: z.string(), source: SourceKey });

/**
 * Optional rules that refine a matrix default with measurements or tags:
 * - gradient: |gradient| < maxRamp → none; maxRamp ≤ g < block → the default; ≥ block → block.
 * - clear_width: width ≥ minimum → none; below → the default.
 * - handrail_and_tactile: none when a handrail and a tactile warning are both known present.
 */
export const EffectRule = z.enum(['gradient', 'clear_width', 'handrail_and_tactile']);
export type EffectRule = z.infer<typeof EffectRule>;

export const EffectEntry = z.intersection(
  Effect,
  z.object({ note: z.string().min(1), rule: EffectRule.optional() }),
);
export type EffectEntry = z.infer<typeof EffectEntry>;

export const ProfilesConfig = z.object({
  version: z.string().min(1),
  profiles: z.array(
    z.object({
      id: ProfileId,
      name: z.string().min(1),
      weight: z.number().nonnegative(),
      caresAbout: z.array(Aspect).min(1),
    }),
  ),
  penaltyLevels: z.record(
    PenaltyLevel,
    z.object({ addM: z.number().positive(), multiplier: z.number().gt(1), source: SourceKey }),
  ),
  effects: z.record(BarrierType, z.record(ProfileId, EffectEntry)),
  /** null = no capital fix for this barrier type. */
  defaultFix: z.record(
    BarrierType,
    z.object({ description: z.string().min(1), unitCostKey: z.string().min(1) }).nullable(),
  ),
  thresholds: z.object({
    maxRampGradientPct: Threshold,
    blockGradientPct: Threshold,
    minClearWidthCm: Threshold,
    detourRatio: Threshold,
    /** A fix "helps" a group if it lowers a passable trip's cost by at least this share (metrics). */
    helpsCostDropPct: Threshold,
  }),
  /** Applied to edges whose confidence is "unknown" when the user chooses to avoid them. */
  unknownPenalty: z.object({ level: PenaltyLevel, source: SourceKey }),
});
export type ProfilesConfig = z.infer<typeof ProfilesConfig>;

export const UnitCost = z.object({
  key: z.string().min(1),
  description: z.string().min(1),
  unit: FixUnit,
  /** null = no cost known yet; fixes using it are left out of ranking. */
  costAED: z.number().nonnegative().nullable(),
  source: SourceKey,
});
export type UnitCost = z.infer<typeof UnitCost>;

/** data/unit-costs.json */
export const UnitCostsFile = z
  .object({ currency: z.literal('AED'), costs: z.array(UnitCost) })
  .superRefine((f, ctx) => {
    const seen = new Set<string>();
    f.costs.forEach((c, i) => {
      if (seen.has(c.key)) ctx.addIssue({ code: 'custom', path: ['costs', i, 'key'], message: `duplicate cost key "${c.key}"` });
      seen.add(c.key);
    });
  });
export type UnitCostsFile = z.infer<typeof UnitCostsFile>;

// ---------------------------------------------------------------- site pack and audit export
// Cross-reference checks for the site pack are added with build-pack (M2).

export const SitePack = z.object({
  kind: z.literal('butterflynav-site-pack'),
  schemaVersion: z.literal(PACK_SCHEMA_VERSION),
  meta: z.object({
    siteId: z.string().regex(/^[a-z0-9-]+$/),
    areaName: z.string().min(1),
    bbox: BBox,
    projection: Projection,
    /** null for a fully simulated site with no OSM data. */
    osm: OsmMeta.nullable(),
    auditDates: z.array(IsoDate),
    builtAt: z.string(),
  }),
  profiles: ProfilesConfig,
  unitCosts: z.array(UnitCost),
  nodes: z.array(GraphNode),
  edges: z.array(GraphEdge),
  barriers: z.array(Barrier),
  checks: z.array(SegmentCheck),
  places: z.array(Place),
  trips: z.array(Trip),
  tripSets: z.array(TripSet),
});
export type SitePack = z.infer<typeof SitePack>;

// ---------------------------------------------------------------- audit observations
// What an auditor recorded, before interpretation. build-pack turns observations into
// Barriers (adding per-group effects, fix and cost) and resolves checked stretches to edges.

const AuditPoint = LatLon.extend({ accuracyM: z.number().nonnegative().optional() });

/** Who wrote the record and when (for every row, whether verified or estimated). */
export const Recorded = z.object({ date: IsoDate, auditor: AuditorInitials });

export const BarrierObservation = z
  .object({
    /** The CSV record_id, e.g. "MA-007". */
    id: Id,
    type: BarrierType,
    notes: z.string().default(''),
    location: z
      .object({
        /** Missing = unplaced: only a note; place it on the map later. */
        from: AuditPoint.optional(),
        /** End of a long barrier (broken paving, steep slope). */
        to: LatLon.optional(),
        note: z.string().optional(),
        method: LocationMethod,
      })
      .refine((l) => l.from !== undefined || (l.note ?? '').trim().length > 0, 'needs coordinates or a location note'),
    measured: Measured.default({}),
    recorded: Recorded,
    verification: Verification,
    provenance: z.enum(['audit', 'simulated']),
    /** Photo file name on the phone, or an IndexedDB blob key. */
    photoRef: z.string().optional(),
    /** edge_id from an app export. A hint only: snapping is always redone against the current graph. */
    edgeIdHint: Id.optional(),
    /** Desk-time override of the default per-group effect. Never set from paper. */
    affectsOverride: z.partialRecord(ProfileId, Effect).optional(),
  })
  .refine((o) => o.type !== 'other' || o.notes.trim().length > 0, {
    path: ['notes'],
    message: 'barrier type "other" needs notes',
  });
export type BarrierObservation = z.infer<typeof BarrierObservation>;

/** A stretch walked and checked; resolved to edges with shortest-path routing in build-pack. */
export const CheckObservation = z.object({
  id: Id,
  from: AuditPoint,
  /** Missing = a check of the nearest edge only. */
  to: LatLon.optional(),
  aspects: z.array(Aspect).min(1),
  /** verified = walked and checked on site; estimated = checked from imagery or memory (with its basis). */
  check: z
    .discriminatedUnion('status', [
      z.object({ status: z.literal('verified') }),
      z.object({ status: z.literal('estimated'), basis: EstimateBasis }),
    ])
    .default({ status: 'verified' }),
  recorded: Recorded,
  locationNote: z.string().optional(),
  notes: z.string().optional(),
  provenance: z.enum(['audit', 'simulated']),
  edgeIdHint: Id.optional(),
});
export type CheckObservation = z.infer<typeof CheckObservation>;

/** One or more teammates' audits for one site (replaces the earlier AuditExport). */
export const AuditFile = z
  .object({
    kind: z.literal('butterflynav-audit'),
    schemaVersion: z.literal(PACK_SCHEMA_VERSION),
    siteId: z.string().regex(/^[a-z0-9-]+$/),
    sources: z.array(z.object({ file: z.string(), rows: z.number().int().nonnegative(), importedAt: z.string() })),
    observations: z.array(BarrierObservation),
    checks: z.array(CheckObservation),
  })
  .superRefine((a, ctx) => {
    const seen = new Set<string>();
    [...a.observations.map((o, i) => ['observations', i, o.id] as const), ...a.checks.map((c, i) => ['checks', i, c.id] as const)].forEach(
      ([list, i, id]) => {
        if (seen.has(id)) ctx.addIssue({ code: 'custom', path: [list, i, 'id'], message: `duplicate record id "${id}"` });
        seen.add(id);
      },
    );
  });
export type AuditFile = z.infer<typeof AuditFile>;

export const UserSettings = z.object({
  profile: ProfileId,
  unknownHandling: z.enum(['penalty', 'passable']),
  maxDetour: z.number().min(1),
  speech: z.boolean(),
});
export type UserSettings = z.infer<typeof UserSettings>;

// ---------------------------------------------------------------- Overpass API response (raw import input)

const OsmTags = z.record(z.string(), z.string());
const Center = z.object({ lat: Lat, lon: Lon });

export const OverpassElement = z.discriminatedUnion('type', [
  z.object({ type: z.literal('node'), id: z.number().int(), lat: Lat, lon: Lon, tags: OsmTags.optional() }),
  z.object({
    type: z.literal('way'),
    id: z.number().int(),
    nodes: z.array(z.number().int()).optional(),
    tags: OsmTags.optional(),
    center: Center.optional(),
  }),
  z.object({ type: z.literal('relation'), id: z.number().int(), tags: OsmTags.optional(), center: Center.optional() }),
  z.object({ type: z.literal('count'), id: z.number().int(), tags: OsmTags }),
]);
export type OverpassElement = z.infer<typeof OverpassElement>;

export const OverpassResponse = z.object({
  osm3s: z.object({ timestamp_osm_base: z.string(), copyright: z.string() }),
  elements: z.array(OverpassElement),
});
export type OverpassResponse = z.infer<typeof OverpassResponse>;

/** Readable one-line-per-problem message for a failed parse, e.g. "edges[3].from: no node …". */
export function formatZodError(error: z.ZodError): string {
  return z.prettifyError(error);
}
