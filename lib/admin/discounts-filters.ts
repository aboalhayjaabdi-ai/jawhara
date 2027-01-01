export type DiscountsListFilters = {
  q?: string;
  kind?: "automatic" | "code";
  status?: "draft" | "scheduled" | "active" | "expired";
  sort?: "title" | "created_at" | "starts_at";
  dir?: "asc" | "desc";
};

type SearchParams = Record<string, string | string[] | undefined>;

function one(v: string | string[] | undefined): string | undefined {
  return (Array.isArray(v) ? v[0] : v) || undefined;
}

export function parseDiscountsListFilters(sp: SearchParams): DiscountsListFilters {
  return {
    q: one(sp.q),
    kind: one(sp.kind) as DiscountsListFilters["kind"],
    status: one(sp.status) as DiscountsListFilters["status"],
    sort: (one(sp.sort) as DiscountsListFilters["sort"]) ?? "created_at",
    dir: (one(sp.dir) as DiscountsListFilters["dir"]) ?? "desc",
  };
}

export function applyDiscountsListFilters<T extends { or: Function; eq: Function; order: Function }>(
  query: T,
  filters: DiscountsListFilters
): T {
  let q: any = query;
  if (filters.q) {
    // Characters with meaning in a PostgREST or() expression / LIKE pattern are neutralised so a
    // search for e.g. "20%" or "a,b" can't break (or widen) the filter.
    const term = filters.q.trim().replace(/[\\%_]/g, "\\$&").replace(/[,()"]/g, " ");
    if (term) q = q.or(`title.ilike.%${term}%,code.ilike.%${term}%`);
  }
  if (filters.kind) q = q.eq("kind", filters.kind);
  if (filters.status) q = q.eq("status", filters.status);
  const sort = filters.sort && ["title", "created_at", "starts_at"].includes(filters.sort) ? filters.sort : "created_at";
  q = q.order(sort, { ascending: filters.dir === "asc" });
  return q;
}
