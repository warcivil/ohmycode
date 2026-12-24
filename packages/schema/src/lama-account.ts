import { Schema } from "effect"
import { Rpc } from "./rpc.js"

const Route = Schema.String.check(Schema.isPattern(/^r[1-9]\d*$/))
export const DesktopRoutes = Schema.Record(Schema.String, Schema.Array(Route))
export const SavedOrder = Schema.Struct({ saved: Schema.Boolean })

export const LamaAccount = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("ready"),
    balance: Schema.Finite,
    currency: Schema.Literal("RUB"),
    desktop_routes: Schema.optional(DesktopRoutes),
    desktop_prices: Schema.optional(Schema.Record(Schema.String, Schema.Array(Schema.Finite))),
  }),
  Schema.Struct({ status: Schema.Literals(["disconnected", "invalid-key", "blocked", "unavailable"]) }),
])

export const LamaAccountRpc = Rpc.define({
  id: "ohmycode.account",
  methods: {
    get: { input: Schema.Struct({}), output: LamaAccount },
    saveRoutes: {
      input: Schema.Struct({
        model: Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/)),
        order: Schema.Array(Route).check(Schema.isMaxLength(16)),
      }),
      output: SavedOrder,
    },
    refresh: { input: Schema.Struct({}), output: Schema.Struct({ updated: Schema.Boolean }) },
    transcribe: {
      input: Schema.Struct({ file: Schema.String }),
      output: Schema.Struct({ text: Schema.String, error: Schema.optional(Schema.String) }),
    },
  },
  events: {},
})
