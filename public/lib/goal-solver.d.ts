export type NodeKind = 'leaf' | 'derived';
export type LeafInputType = 'text' | 'select' | 'boolean';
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

export interface CacheEntry {
  nodeId?: string;
  value?: unknown;
  inputSignature?: string;
  revision?: number;
  stale?: boolean;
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

export declare const GOAL_PACKS: Record<string, GoalPack>;
export declare const GOAL_PACK_ORDER: string[];

export declare function isFactPresent(value: unknown): boolean;
export declare function canonicalizeFact(node: GoalNode, value: unknown): unknown;
export declare function getGoalPack(packId: string): GoalPack;
export declare function canonicalizeFacts(packId: string, rawFacts?: Record<string, unknown>): Record<string, unknown>;
export declare function canonicalFactDiff(
  packId: string,
  prevFacts?: Record<string, unknown>,
  nextFacts?: Record<string, unknown>,
): CanonicalFactDiff;
export declare function computeNodeInputSignature(
  packId: string,
  nodeId: string,
  canonicalFacts: Record<string, unknown>,
  activeSet: Set<string>,
  memo?: Map<string, string>,
): string;
export declare function solveGoalFrontier(
  packId: string,
  facts?: Record<string, unknown>,
  cache?: Record<string, CacheEntry>,
  changedKey?: string | string[],
): GoalFrontierResult;
export declare function commitFactsToCache(
  packId: string,
  facts: Record<string, unknown>,
  prevCache?: Record<string, CacheEntry>,
  revision?: number,
): Record<string, CacheEntry>;
export declare function synthesizeDerivedArtifact(
  packId: string,
  nodeId: string,
  rawFacts: Record<string, unknown>,
  cache?: Record<string, CacheEntry>,
): { title: string; summary: string; fields: Record<string, unknown> };
export declare function extractFactsFromText(
  packId: string,
  text: string,
  prevFacts?: Record<string, unknown>,
): {
  extractedFacts: Record<string, unknown>;
  canonicalFacts: Record<string, unknown>;
  diff: CanonicalFactDiff;
};
