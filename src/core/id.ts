/**
 * Stable monotonic ID generator for objects, vertices, edges, half-edges, and faces.
 * IDs are never reused within a session, keeping future animation bindings
 * (skin weights, keyframes, bone attachments) deterministic and stable.
 */

export type EntityId = number;

export class IdGenerator {
  private nextId: EntityId = 1;

  public next(): EntityId {
    return this.nextId++;
  }

  public peek(): EntityId {
    return this.nextId;
  }

  public ensureAbove(id: EntityId): void {
    if (id >= this.nextId) {
      this.nextId = id + 1;
    }
  }

  public reset(startAt: EntityId = 1): void {
    this.nextId = startAt;
  }
}

export const globalObjectIdGenerator = new IdGenerator();
