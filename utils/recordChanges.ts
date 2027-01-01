// Works out what changed between two copies of a record, so a save writes only those
// fields and never overwrites something a colleague changed in the meantime.

export type RecordChange =
  | { kind: 'set'; path: string[]; value: unknown }
  | { kind: 'remove'; path: string[] }
  | { kind: 'list'; path: string[]; key: string; upserts: any[]; removals: string[] };

// Fields made of many independent ticks: saved one tick at a time.
const MAP_FIELDS = new Set(['insuranceWorkflowProgress', 'onboardingProgress', 'checklistProgress', 'checklistDates']);
// Lists whose entries belong to different people or instalments: merged entry by entry.
const LIST_FIELDS: Record<string, string> = { levyInstalmentStatuses: 'dueDate', conflictRegister: 'id', onboardingNotes: 'id' };
// Never written from a form. Meetings have their own records; the log is only ever added to.
const SKIPPED = new Set(['id', 'meetings', 'disclosureLog']);

const isMap = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Same content, ignoring key order and treating a missing field as the same as an undefined one. */
export const sameValue = (a: any, b: any): boolean => {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => sameValue(x, b[i]));
  if (isMap(a) && isMap(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => sameValue(a[k], b[k]));
  return false;
};

/** Firestore refuses undefined anywhere inside a value. */
export const stripUndefined = (v: any): any => {
  if (Array.isArray(v)) return v.map(stripUndefined);
  if (isMap(v)) return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, stripUndefined(x)]));
  return v;
};

// Entries can only be matched up when every one has its own key.
const hasUniqueKeys = (list: any[], key: string) =>
  list.every(x => isMap(x) && x[key]) && new Set(list.map(x => x[key])).size === list.length;

export const diffRecord = (before: object, after: object): RecordChange[] => {
  const b = before as Record<string, any>, a = after as Record<string, any>;
  const changes: RecordChange[] = [];
  new Set([...Object.keys(b), ...Object.keys(a)]).forEach(field => {
    if (!field || SKIPPED.has(field) || sameValue(b[field], a[field])) return;
    const was = b[field], now = a[field];
    if (now === undefined) { changes.push({ kind: 'remove', path: [field] }); return; }

    // Emptying the insurance steps means the policy was renewed, so the whole set is replaced.
    const isReset = field === 'insuranceWorkflowProgress' && isMap(now) && Object.keys(now).length === 0;
    if (MAP_FIELDS.has(field) && isMap(now) && !isReset) {
      const old = isMap(was) ? was : {};
      new Set([...Object.keys(old), ...Object.keys(now)]).forEach(k => {
        if (!k || sameValue(old[k], now[k])) return;
        changes.push(now[k] === undefined
          ? { kind: 'remove', path: [field, k] }
          : { kind: 'set', path: [field, k], value: stripUndefined(now[k]) });
      });
      return;
    }

    const key = LIST_FIELDS[field];
    const old = Array.isArray(was) ? was : [];
    if (key && Array.isArray(now) && hasUniqueKeys(old, key) && hasUniqueKeys(now, key)) {
      const oldByKey = new Map(old.map(x => [x[key], x]));
      const keep = new Set(now.map(x => x[key]));
      changes.push({
        kind: 'list', path: [field], key,
        upserts: now.filter(x => !sameValue(oldByKey.get(x[key]), x)).map(stripUndefined),
        removals: old.map(x => x[key]).filter(k => !keep.has(k)),
      });
      return;
    }
    changes.push({ kind: 'set', path: [field], value: stripUndefined(now) });
  });
  return changes;
};

export const applyListChange = (live: any[] | undefined, c: Extract<RecordChange, { kind: 'list' }>): any[] => {
  const removed = new Set(c.removals);
  const pending = new Map(c.upserts.map(x => [x[c.key], x]));
  const out = (live || []).filter(x => !removed.has(x?.[c.key])).map(x => {
    const replacement = pending.get(x?.[c.key]);
    if (!replacement) return x;
    pending.delete(x[c.key]);
    return replacement;
  });
  return [...out, ...pending.values()];
};

/** The record as it will look once the changes are applied on top of `live`. */
export const applyChanges = <T extends object>(live: T, changes: RecordChange[]): T => {
  const out: Record<string, any> = { ...live };
  changes.forEach(c => {
    const [field, sub] = c.path;
    if (c.kind === 'list') { out[field] = applyListChange(out[field], c); return; }
    if (sub !== undefined) {
      const map = { ...(out[field] || {}) };
      if (c.kind === 'remove') delete map[sub]; else map[sub] = c.value;
      out[field] = map;
    } else if (c.kind === 'remove') delete out[field];
    else out[field] = c.value;
  });
  return out as T;
};

/**
 * A colleague saved while this form was open. Keeps what this person edited and takes the
 * colleague's version of everything else. `conflicts` lists fields both people changed.
 */
export const mergeRemote = <T extends object>(baseline: T, form: T, remote: T): { merged: T; conflicts: string[] } => {
  const mine = diffRecord(baseline, form);
  const b = baseline as Record<string, any>, r = remote as Record<string, any>, f = form as Record<string, any>;
  const conflicts = mine
    .filter(c => c.kind !== 'list' && c.path.length === 1)
    .map(c => c.path[0])
    .filter(k => !sameValue(b[k], r[k]) && !sameValue(f[k], r[k]));
  return { merged: applyChanges(remote, mine), conflicts };
};

type WithId = { id: string };
/** Same idea for the meetings list. A meeting this person deleted stays deleted; new ones are kept. */
export const mergeMeetings = <M extends WithId>(baseline: M[], form: M[], remote: M[], deletedIds: Set<string>): M[] => {
  const was = new Map(baseline.map(m => [m.id, m]));
  const mine = new Map(form.map(m => [m.id, m]));
  const remoteIds = new Set(remote.map(m => m.id));
  return [
    ...remote.filter(m => !deletedIds.has(m.id)).map(m => {
      const old = was.get(m.id), edited = mine.get(m.id);
      return old && edited ? applyChanges(m, diffRecord(old, edited)) : m;
    }),
    ...form.filter(m => !remoteIds.has(m.id) && !was.has(m.id)),
  ];
};
