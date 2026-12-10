import { createHash } from "node:crypto"
import { Effect, Exit, Scope } from "effect"
import type { Mcp } from "@opencode/schema/mcp"
import type { McpClient } from "./client.js"

type Client = McpClient.Connection
type Listener = {
  onClose?: (reason: string) => void
  onToolsChanged?: () => void
  onPromptsChanged?: () => void
  onResourcesChanged?: () => void
}

type Slot = { connection: Client; scope: Scope.Closeable; listeners: Set<Listener> }

// Credential services belong to the server runtime. Separate runtimes must never share transports.
const pools = new WeakMap<object, Map<string, Slot>>()

export function remoteKey(name: string, remote: Mcp.RemoteConfig, credential: string | undefined, info?: object) {
  const headers = Object.entries(remote.headers ?? {}).sort(([a], [b]) => a.localeCompare(b))
  return createHash("sha256")
    .update(JSON.stringify([name, { ...remote, headers }, credential, info]))
    .digest("hex")
}

// Called under the endpoint startup lock. The transport outlives each individual project's claim.
const acquireSlot = Effect.fnUntraced(function* <E, R>(
  runtime: object,
  key: string,
  open: Effect.Effect<Client, E, R | Scope.Scope>,
  handler: McpClient.ElicitationHandler,
) {
  const slots = pools.get(runtime) ?? new Map<string, Slot>()
  pools.set(runtime, slots)
  let slot = slots.get(key)
  if (!slot) {
    const scope = yield* Scope.make()
    const connection = yield* open.pipe(
      Scope.provide(scope),
      Effect.onExit((exit) => (Exit.isFailure(exit) ? Scope.close(scope, exit) : Effect.void)),
    )
    if (!connection.modern) {
      yield* Effect.addFinalizer((exit) => Scope.close(scope, exit))
      return connection
    }
    const listeners = new Set<Listener>()
    const created = { connection, scope, listeners }
    slots.set(key, created)
    connection.onClose((reason) => {
      if (slots.get(key) === created) slots.delete(key)
      for (const listener of listeners) listener.onClose?.(reason)
    })
    connection.onToolsChanged(() => {
      for (const l of listeners) l.onToolsChanged?.()
    })
    connection.onPromptsChanged(() => {
      for (const l of listeners) l.onPromptsChanged?.()
    })
    connection.onResourcesChanged(() => {
      for (const l of listeners) l.onResourcesChanged?.()
    })
    slot = created
  }
  const held = slot
  const listener: Listener = {}
  held.listeners.add(listener)
  yield* Effect.addFinalizer((exit) =>
    Effect.suspend(() => {
      held.listeners.delete(listener)
      if (held.listeners.size) return Effect.void
      if (slots.get(key) === held) slots.delete(key)
      return Scope.close(held.scope, exit)
    }),
  )
  const client = held.connection
  return {
    ...client,
    callTool: (input) => client.callTool({ ...input, elicitation: handler }),
    readResource: (input) => client.readResource({ ...input, elicitation: handler }),
    prompt: (input) => client.prompt({ ...input, elicitation: handler }),
    onClose: (callback) => {
      listener.onClose = callback
    },
    onSessionExpired: () => {}, // Only legacy transports have expiring sessions.
    onToolsChanged: (callback) => {
      listener.onToolsChanged = callback
    },
    onPromptsChanged: (callback) => {
      listener.onPromptsChanged = callback
    },
    onResourcesChanged: (callback) => {
      listener.onResourcesChanged = callback
    },
  } satisfies Client
})

// Register ownership atomically once the (interruptible) handshake has succeeded.
export function acquire<E, R>(
  runtime: object,
  key: string,
  open: Effect.Effect<Client, E, R | Scope.Scope>,
  handler: McpClient.ElicitationHandler,
) {
  return Effect.uninterruptibleMask((restore) => acquireSlot(runtime, key, restore(open), handler))
}
