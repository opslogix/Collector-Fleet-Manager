import { Operation_OpType } from '../../../gen/collector/v2/collector_pb';
import { AttributePair, AttributeReplacePair } from '../types';

/** JSON-shaped `Operation` accepted by BulkUpdateCollectors. */
export interface OperationInit {
  op: Operation_OpType;
  path: string;
  from?: string;
  value?: string;
  oldValue?: string;
}

const path = (name: string) => `remoteAttributes.${name}`;
const named = (p: AttributePair) => p.name.trim() !== '';

/** Operations for one "replace" row: rename via MOVE, then REPLACE the value (guarded by the old value). */
export function replaceOperations(pair: AttributeReplacePair): OperationInit[] {
  const ops: OperationInit[] = [];
  if (pair.current.name !== pair.next.name) {
    ops.push({ op: Operation_OpType.MOVE, from: path(pair.current.name), path: path(pair.next.name) });
  }
  if (pair.next.value !== '' && pair.current.value !== pair.next.value) {
    const replace: OperationInit = { op: Operation_OpType.REPLACE, path: path(pair.next.name), value: pair.next.value };
    if (pair.current.value !== '') {
      replace.oldValue = pair.current.value;
    }
    ops.push(replace);
  }
  return ops;
}

/** Flattens the bulk edit modal's add / remove / replace sections into ordered operations. */
export function buildBulkOperations(params: {
  add: AttributePair[];
  remove: AttributePair[];
  replace: AttributeReplacePair[];
}): OperationInit[] {
  return [
    ...params.add.filter(named).map((a) => ({ op: Operation_OpType.ADD, path: path(a.name), value: a.value })),
    ...params.remove.filter(named).map((a) => ({ op: Operation_OpType.REMOVE, path: path(a.name) })),
    ...params.replace.filter((p) => named(p.current) && named(p.next)).flatMap(replaceOperations),
  ];
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

/** Remote attributes after applying an edited list of pairs (empty-name rows dropped). */
export function pairsToAttributes(pairs: AttributePair[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of pairs) {
    if (p.name.trim() !== '') {
      out[p.name.trim()] = p.value;
    }
  }
  return out;
}

export function attributesEqual(a: Record<string, string>, b: Record<string, string>): boolean {
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  return ak.length === bk.length && ak.every((k) => Object.hasOwn(b, k) && b[k] === a[k]);
}
