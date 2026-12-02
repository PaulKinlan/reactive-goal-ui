export type NodeKind = 'leaf' | 'derived';
export type LeafInputType = 'text' | 'select' | 'boolean';
export type FactSource = 'extracted' | 'human';
export type FactNormalizer =
  | 'city'
  | 'dates'
  | 'currency'
  | 'boolean'
  | 'duration'
  | 'percent'
  | 'enum'
  | 'text';

export interface NodeCondition {
  factKey: string;
  equals: string | boolean;
  description: string;
  fn: (facts: Record<string, unknown>) => boolean;
}

export interface GoalNode {
  id: string;
  label: string;
  kind: NodeKind;
  column: number;
  inputType?: LeafInputType;
  normalizer?: FactNormalizer;
  options?: string[];
  placeholder?: string;
  helpText: string;
  deps?: string[];
  when?: NodeCondition;
  artifactTitle?: string;
  artifactOrder?: number;
}

export interface GoalPack {
  id: string;
  title: string;
  shortLabel: string;
  description: string;
  defaultIntake: string;
  paraphrasedIntake: string;
  nodes: GoalNode[];
}

export type GoalPackInput = string | GoalPack;

export interface CacheEntry {
  nodeId?: string;
  value?: unknown;
  inputSignature?: string;
  revision?: number;
  stale?: boolean;
}

export interface FactConflict {
  key: string;
  humanValue: unknown;
  extractedValue: unknown;
  resolution: 'preserved-human';
}

export interface NodeSolveState {
  id: string;
  label: string;
  kind: NodeKind;
  status: 'satisfied' | 'missing' | 'conditional-inactive' | 'ready' | 'invalidated' | 'cached' | 'blocked';
  value?: unknown;
  activeDeps: string[];
  blockedBy: string[];
  inputSignature: string;
  whenDescription: string | null;
  cacheEntry?: CacheEntry;
}

export interface GoalFrontierResult {
  packId: string;
  canonicalFacts: Record<string, unknown>;
  activeNodes: string[];
  inactiveConditional: string[];
  satisfied: string[];
  satisfiedLeaves: string[];
  missingLeaves: string[];
  readyToPull: string[];
  blocked: string[];
  invalidated: string[];
  reusedCached: string[];
  deactivated: string[];
  dirtySeeds: string[];
  cycles: string[][];
  nodeStates: Record<string, NodeSolveState>;
}

export interface CanonicalFactDiff {
  canonicalPrev: Record<string, unknown>;
  canonicalNext: Record<string, unknown>;
  changedKeys: string[];
  unchangedKeys: string[];
  addedKeys: string[];
  removedKeys: string[];
  earlyCutoff: boolean;
}

export interface FactExtractionResult {
  extractedFacts: Record<string, unknown>;
  canonicalFacts: Record<string, unknown>;
  factSources: Record<string, FactSource>;
  conflicts: FactConflict[];
  clearedKeys: string[];
  diff: CanonicalFactDiff;
}

export declare class GoalCycleError extends Error {
  code: 'GOAL_CYCLE_DETECTED';
  cycles: string[][];
  packId: string;
  constructor(cycles: string[][], packId?: string);
}

export declare const GOAL_PACKS: Record<string, GoalPack>;
export declare const GOAL_PACK_ORDER: string[];

export declare function isFactPresent(value: unknown): boolean;
export declare function canonicalizeFact(node: GoalNode, value: unknown): unknown;
export declare function getGoalPack(packIdOrPack: GoalPackInput): GoalPack;
export declare function detectGoalCycles(packIdOrPack: GoalPackInput, activeSet?: Set<string>): string[][];
export declare function canonicalizeFacts(packIdOrPack: GoalPackInput, rawFacts?: Record<string, unknown>): Record<string, unknown>;
export declare function canonicalFactDiff(
  packIdOrPack: GoalPackInput,
  prevFacts?: Record<string, unknown>,
  nextFacts?: Record<string, unknown>,
): CanonicalFactDiff;
export declare function computeNodeInputSignature(
  packIdOrPack: GoalPackInput,
  nodeId: string,
  canonicalFacts: Record<string, unknown>,
  activeSet: Set<string>,
  memo?: Map<string, string>,
  visiting?: Set<string>,
): string;
export declare function solveGoalFrontier(
  packIdOrPack: GoalPackInput,
  facts?: Record<string, unknown>,
  cache?: Record<string, CacheEntry>,
  changedKey?: string | string[],
): GoalFrontierResult;
export declare function commitFactsToCache(
  packIdOrPack: GoalPackInput,
  facts: Record<string, unknown>,
  prevCache?: Record<string, CacheEntry>,
  revision?: number,
): Record<string, CacheEntry>;
export declare function synthesizeDerivedArtifact(
  packIdOrPack: GoalPackInput,
  nodeId: string,
  rawFacts: Record<string, unknown>,
  cache?: Record<string, CacheEntry>,
): { title: string; summary: string; fields: Record<string, unknown> };
export declare function mergeExtractedFactsWithProvenance(
  packIdOrPack: GoalPackInput,
  prevFacts?: Record<string, unknown>,
  rawExtractedFacts?: Record<string, unknown>,
  prevSources?: Record<string, FactSource>,
): FactExtractionResult;
export declare function extractFactsFromText(
  packIdOrPack: GoalPackInput,
  text: string,
  prevFacts?: Record<string, unknown>,
  prevSources?: Record<string, FactSource>,
): FactExtractionResult;
export interface WebMcpSchemaProperty {
  type: 'string' | 'boolean';
  title: string;
  description: string;
  enum?: string[];
  minLength?: number;
  examples?: string[];
}

export interface WebMcpToolSchema {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, WebMcpSchemaProperty>;
    required: string[];
    additionalProperties: false;
  };
  frontierMeta: {
    packId: string;
    missingLeaves: string[];
    satisfiedLeaves: string[];
    activeLeafCount: number;
    staticLeafCount: number;
    omittedFieldCount: number;
  };
}

export declare function buildParaphraseForCurrentFacts(
  packIdOrPack: GoalPackInput,
  facts?: Record<string, unknown>,
): string;
export declare function compileFrontierWebMcpSchema(
  packIdOrPack: GoalPackInput,
  solved: GoalFrontierResult,
): WebMcpToolSchema;
