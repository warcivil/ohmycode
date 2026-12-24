import { Schema } from "effect"

const Amount = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))

export const Prices = Schema.Struct({
  unit: Schema.Literal("USD/1M tokens"),
  usd_rub_rate: Schema.Finite.check(Schema.isGreaterThan(0)),
  request_prices_rub: Schema.optional(Schema.Record(Schema.String, Amount)),
  prices: Schema.Record(Schema.String, Schema.Array(Schema.NullOr(Amount))),
})

const Health = Schema.Struct({
  is_up: Schema.NullOr(Schema.Boolean),
  ttft_ms: Schema.NullOr(Schema.Number),
  checked_at: Schema.NullOr(Schema.String),
  live_status: Schema.optional(Schema.NullOr(Schema.String)),
  api_temporarily_disabled: Schema.optional(Schema.Boolean),
})

const ModelHealth = Schema.Struct({
  ...Health.fields,
  providers: Schema.optional(Schema.Record(Schema.String, Health)),
})

export const Status = Schema.Struct({ models: Schema.Record(Schema.String, ModelHealth) })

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
