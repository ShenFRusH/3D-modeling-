import type { EntityId } from '../id';
import type { HalfEdgeMesh } from '../mesh/halfEdge';

/**
 * Non-destructive modifier stack interface (implemented in Stage 4:
 * Mirror, Subdivision, Array, Boolean).
 */

export type ModifierType = 'mirror' | 'subdivision' | 'array' | 'boolean';

export interface MeshModifier {
  readonly id: EntityId;
  readonly type: ModifierType;
  name: string;
  enabled: boolean;
  /** Evaluates the modifier non-destructively, returning a derived mesh. */
  apply(input: HalfEdgeMesh): HalfEdgeMesh;
}
