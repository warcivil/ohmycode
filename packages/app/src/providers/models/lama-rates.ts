import { Schema } from "effect"

const Amount = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))

const Tier = Schema.Struct({
  input_tokens_above: Schema.Number,
  input: Amount,
  output: Amount,
  cache_read: Schema.optional(Schema.NullOr(Amount)),
  cache_write_5m: Schema.optional(Schema.NullOr(Amount)),
})
const History = Schema.Struct({
  availability_pct: Schema.NullOr(Schema.Number),
  segments: Schema.Array(
    Schema.Struct({
      state: Schema.String,
      total: Schema.optional(Schema.Number),
      up: Schema.optional(Schema.Number),
      checked_at: Schema.optional(Schema.NullOr(Schema.String)),
    }),
  ),
})
export const Prices = Schema.Struct({
  unit: Schema.Literal("USD/1M tokens"),
  usd_rub_rate: Schema.Finite.check(Schema.isGreaterThan(0)),
  request_prices_rub: Schema.optional(Schema.Record(Schema.String, Amount)),
  routes: Schema.optional(Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.String))),
  minimum_rub: Schema.optional(Schema.Record(Schema.String, Schema.NullOr(Amount))),
  long_context: Schema.optional(Schema.Record(Schema.String, Tier)),
  prices: Schema.Record(Schema.String, Schema.Array(Schema.NullOr(Amount))),
})

const Health = Schema.Struct({
  is_base: Schema.optional(Schema.Boolean),
  cache_read_pct: Schema.optional(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 100 }))),
  history: Schema.optional(Schema.Record(Schema.String, Schema.NullOr(History))),
  is_up: Schema.NullOr(Schema.Boolean),
  ttft_ms: Schema.NullOr(Schema.Number),
  checked_at: Schema.NullOr(Schema.String),
  live_status: Schema.optional(Schema.NullOr(Schema.String)),
  api_temporarily_disabled: Schema.optional(Schema.Boolean),
})

const ModelHealth = Schema.Struct({
  ...Health.fields,
  auto_order: Schema.optional(Schema.Array(Schema.String)),
  providers: Schema.optional(Schema.Record(Schema.String, Health)),
})

export const Status = Schema.Struct({ models: Schema.Record(Schema.String, ModelHealth) })

const decodePrices = Schema.decodeUnknownSync(Prices)
const decodeStatus = Schema.decodeUnknownSync(Status)

export function decodeCatalog(input: unknown): typeof Prices.Type & typeof Status.Type {
  const prices = decodePrices(input)
  try {
    return { ...prices, ...decodeStatus(input) }
  } catch {
    // Invalid telemetry must not invalidate independent retail rates.
    return { ...prices, models: {} }
  }
}

export function routeIds(catalog: (typeof Prices.Type & Partial<typeof Status.Type>) | undefined, model: string) {
  const routes = catalog?.routes?.[model]
  // A model sold under its common ID has no separately callable -r1 alias.
  if (!routes) return catalog?.request_prices_rub?.[model] != null || lamaPrice(catalog, model) ? ["common"] : []
  const ids = Object.keys(routes)
    .filter(
      (id) =>
        /^r[1-9]\d*$/.test(id) &&
        routes[id] === model + "-" + id &&
        catalog?.prices[routes[id]]?.[0] != null &&
        catalog?.prices[routes[id]]?.[1] != null,
    )
    .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
  const auto = catalog?.models?.[model]?.auto_order ?? []
  return [...new Set([...auto.filter((id) => ids.includes(id)), ...ids])]
}

export function routeLayout(ids: readonly string[], order: readonly string[], previous: readonly string[] = []) {
  const active = order.filter((id) => ids.includes(id))
  const prior = previous.filter((id) => ids.includes(id))
  const keep = prior.filter((id) => active.includes(id))
  const head = active.length === keep.length && active.every((id, i) => keep[i] === id) ? prior : active
  return [...head, ...ids.filter((id) => !head.includes(id))]
}

export function lamaPrice(prices: typeof Prices.Type | undefined, model: string) {
  if (prices?.request_prices_rub?.[model] != null) return undefined

  const key = Object.keys(prices?.prices ?? {})
    .sort((a, b) => b.length - a.length)
    .find((prefix) => model.startsWith(prefix))

  const value = key ? prices?.prices[key] : undefined

  if (value?.[0] == null || value[1] == null) return undefined

  return [value[0], value[1], ...value.slice(2)] as const
}

export function lamaStatus(health: typeof Health.Type | undefined) {
  if (health?.api_temporarily_disabled) return "down"

  if (!health?.checked_at || health.is_up === null) return "unknown"
  const checked = Date.parse(health.checked_at)

  // Health checks run every 30 minutes by day and 60 minutes at night.
  if (!Number.isFinite(checked) || Date.now() - checked > 75 * 60_000 || checked > Date.now() + 60_000) return "unknown"

  if (!health.is_up || health.live_status === "red") return "down"

  if (health.live_status === "orange" || (health.ttft_ms ?? 0) >= 30_000) return "slow"

  return "up"
}
