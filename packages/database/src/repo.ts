import type { ClientSession, Model } from "mongoose";

/** Transaction handle. Pass it to every call that must commit or roll back together. */
export type Tx = ClientSession;

type Filter = Record<string, unknown>;
type Direction = "asc" | "desc";
export type OrderBy = Partial<Record<string, Direction>> | Partial<Record<string, Direction>>[];

/** Thrown by `update`/`delete` when no document matches, like a "record not found" error. */
export class RecordNotFoundError extends Error {
  constructor(readonly entity: string) {
    super(`${entity} record not found`);
    this.name = "RecordNotFoundError";
  }
}

/**
 * Rewrites `id` to `_id` (top level and inside $and/$or/$nor), so callers write
 * `{ id, organizationId }` and never need to know ids are stored as `_id`.
 */
function toFilter(f: Filter | undefined): Filter {
  if (!f) return {};
  const out: Filter = {};
  for (const [k, v] of Object.entries(f)) {
    if (k === "id") out._id = v;
    else if ((k === "$and" || k === "$or" || k === "$nor") && Array.isArray(v)) out[k] = v.map((x) => toFilter(x as Filter));
    else out[k] = v;
  }
  return out;
}

const toSort = (o?: OrderBy): [string, 1 | -1][] | undefined => {
  if (!o) return undefined;
  const list = Array.isArray(o) ? o : [o];
  const sort: [string, 1 | -1][] = [];
  for (const item of list) for (const [k, d] of Object.entries(item)) sort.push([k === "id" ? "_id" : k, d === "desc" ? -1 : 1]);
  return sort.length ? sort : undefined;
};

/** Stored document -> row: `_id` becomes `id`. */
function toRow<Row>(raw: Record<string, unknown>): Row {
  const { _id, __v, ...rest } = raw;
  void __v;
  return { id: _id, ...rest } as Row;
}

function toData(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    out[k === "id" ? "_id" : k] = v;
  }
  return out;
}

interface Read {
  where?: Filter;
  orderBy?: OrderBy;
  skip?: number;
  take?: number;
  tx?: Tx;
}

interface Write {
  where: Filter;
  /** Fields to set. `undefined` values are skipped; `null` stores null. */
  data?: Record<string, unknown>;
  /** Fields to add to atomically, e.g. `{ failedLoginCount: 1 }`. */
  inc?: Record<string, number>;
  tx?: Tx;
}

/**
 * Small typed repository over a Mongoose model. Reads return plain objects with `id`
 * (no Mongoose documents leak out), filters are ordinary MongoDB filters, and every method
 * accepts the transaction handle so a write and its audit entry commit together.
 */
export class Repo<Row extends { id: string }> {
  constructor(
    readonly model: Model<any>,
    readonly name: string,
  ) {}

  async findMany(a: Read = {}): Promise<Row[]> {
    let q = this.model.find(toFilter(a.where));
    const sort = toSort(a.orderBy);
    if (sort) q = q.sort(sort);
    if (a.skip) q = q.skip(a.skip);
    if (a.take !== undefined) q = q.limit(a.take);
    if (a.tx) q = q.session(a.tx);
    return (await q.lean()).map((r) => toRow<Row>(r as Record<string, unknown>));
  }

  async findFirst(a: Omit<Read, "skip" | "take"> = {}): Promise<Row | null> {
    const rows = await this.findMany({ ...a, take: 1 });
    return rows[0] ?? null;
  }

  async findFirstOrThrow(a: Omit<Read, "skip" | "take"> = {}): Promise<Row> {
    const row = await this.findFirst(a);
    if (!row) throw new RecordNotFoundError(this.name);
    return row;
  }

  async findById(id: string, tx?: Tx): Promise<Row | null> {
    return this.findFirst({ where: { id }, tx });
  }

  async findByIdOrThrow(id: string, tx?: Tx): Promise<Row> {
    return this.findFirstOrThrow({ where: { id }, tx });
  }

  async count(a: { where?: Filter; tx?: Tx } = {}): Promise<number> {
    const q = this.model.countDocuments(toFilter(a.where));
    if (a.tx) q.session(a.tx);
    return q;
  }

  async distinct(field: string, where: Filter = {}, tx?: Tx): Promise<string[]> {
    const q = this.model.distinct(field === "id" ? "_id" : field, toFilter(where));
    if (tx) q.session(tx);
    return (await q) as string[];
  }

  async create(a: { data: Record<string, unknown>; tx?: Tx }): Promise<Row> {
    const [doc] = await this.model.create([toData(a.data)], { session: a.tx });
    return toRow<Row>(doc!.toObject() as Record<string, unknown>);
  }

  async createMany(a: { data: Record<string, unknown>[]; tx?: Tx }): Promise<number> {
    if (!a.data.length) return 0;
    const docs = await this.model.create(a.data.map(toData), { session: a.tx, ordered: true });
    return docs.length;
  }

  async update(a: Write): Promise<Row> {
    const row = await this.updateOrNull(a);
    if (!row) throw new RecordNotFoundError(this.name);
    return row;
  }

  async updateOrNull(a: Write): Promise<Row | null> {
    const update: Record<string, unknown> = {};
    const data = toData(a.data ?? {});
    if (Object.keys(data).length) update.$set = data;
    if (a.inc && Object.keys(a.inc).length) update.$inc = a.inc;
    const raw = await this.model
      .findOneAndUpdate(toFilter(a.where), update, { new: true, session: a.tx, lean: true })
      .exec();
    return raw ? toRow<Row>(raw as Record<string, unknown>) : null;
  }

  /** Returns how many documents matched (and were updated). */
  async updateMany(a: Write): Promise<{ count: number }> {
    const update: Record<string, unknown> = {};
    const data = toData(a.data ?? {});
    if (Object.keys(data).length) update.$set = data;
    if (a.inc && Object.keys(a.inc).length) update.$inc = a.inc;
    const res = await this.model.updateMany(toFilter(a.where), update, { session: a.tx });
    return { count: res.matchedCount };
  }

  async delete(a: { where: Filter; tx?: Tx }): Promise<void> {
    const res = await this.model.deleteOne(toFilter(a.where), { session: a.tx });
    if (res.deletedCount !== 1) throw new RecordNotFoundError(this.name);
  }

  async deleteMany(a: { where?: Filter; tx?: Tx } = {}): Promise<{ count: number }> {
    const res = await this.model.deleteMany(toFilter(a.where), { session: a.tx });
    return { count: res.deletedCount };
  }
}

/** Escapes user text for use inside a case-insensitive "contains" regular expression. */
export const contains = (text: string): { $regex: string; $options: string } => ({
  $regex: text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  $options: "i",
});

/**
 * Attaches a related row to each item (a left join): `attach(items, "centreId", centres, "centre")`
 * adds `item.centre` (or null). One query for the whole list, not one per item.
 */
export async function attach<T extends Record<string, any>, R extends { id: string }, K extends string>(
  items: T[],
  foreignKey: keyof T & string,
  repo: Repo<R>,
  as: K,
  pick?: readonly (keyof R)[],
  tx?: Tx,
): Promise<(T & Record<K, Partial<R> | null>)[]> {
  const ids = [...new Set(items.map((i) => i[foreignKey] as unknown).filter((v): v is string => typeof v === "string"))];
  const rows = ids.length ? await repo.findMany({ where: { id: { $in: ids } }, tx }) : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return items.map((i) => {
    const r = byId.get(i[foreignKey] as string);
    const value = r ? (pick ? Object.fromEntries(pick.map((k) => [k, r[k]])) : r) : null;
    return { ...i, [as]: value } as T & Record<K, Partial<R> | null>;
  });
}
