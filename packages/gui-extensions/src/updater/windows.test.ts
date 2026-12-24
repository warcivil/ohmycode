import assert from "node:assert/strict"
import { isString } from "effect/Predicate"
import { createServer } from "node:http"
import { once } from "node:events"
import { expect, test } from "bun:test"
import type { AppUpdater } from "electron-updater"
import { downloadWindowsUpdate } from "./windows"

const headers = { "User-Agent": "ohmycode/prod/test/desktop" }

function updater(downloadUpdate: AppUpdater["downloadUpdate"]) {
  return {
    requestHeaders: headers,
    disableDifferentialDownload: false,
    downloadUpdate,
  }
}

test("successful Windows update keeps the normal delivery path", async () => {
  let calls = 0

  const client = updater(async () => {
    calls++

    return ["update.exe"]
  })

  expect(await downloadWindowsUpdate(client)).toEqual(["update.exe"])
  expect(calls).toBe(1)
})

test("an unavailable mirror falls back to one full origin range and restores settings", async () => {
  const requests: string[] = []

  await using server = createServer((request, response) => {
    const range = request.headers.range

    requests.push([request.url, range, request.headers["user-agent"]].join(" "))

    if (request.url === "/mirror") return response.writeHead(503).end()

    if (!range) return response.writeHead(302, { Location: "/mirror" }).end()

    response.writeHead(206, { "Content-Range": "bytes 0-8/9" }).end("installer")
  })

  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()

  assert(address && !isString(address))

  const client = updater(async () => {
    const response = await Bun.fetch(`http://127.0.0.1:${address.port}/`, {
      headers: { ...client.requestHeaders, Connection: "close" },
    })

    if (!response.ok) throw new Error(`Cannot download "${response.url}", status ${response.status}: unavailable`)

    expect(client.disableDifferentialDownload).toBe(true)

    return [await response.text()]
  })

  expect(await downloadWindowsUpdate(client)).toEqual(["installer"])
  expect(requests).toEqual([
    "/  ohmycode/prod/test/desktop",
    "/mirror  ohmycode/prod/test/desktop",
    "/ bytes=0- ohmycode/prod/test/desktop",
  ])
  expect(client.requestHeaders).toBe(headers)
  expect(client.disableDifferentialDownload).toBe(false)
})

test.each(["net::ERR_EMPTY_RESPONSE", "net::ERR_NAME_NOT_RESOLVED", "net::ERR_CONNECTION_RESET"])(
  "stops after one fallback for %s and restores full-download settings",
  async (message) => {
    let calls = 0

    const client = updater(async () => {
      calls++

      throw new Error(calls === 1 ? message : "Request timed out")
    })

    client.disableDifferentialDownload = true
    await expect(downloadWindowsUpdate(client)).rejects.toThrow("Request timed out")
    expect(calls).toBe(2)
    expect(client.requestHeaders).toBe(headers)
    expect(client.disableDifferentialDownload).toBe(true)
  },
)

test.each(["cancelled", "sha512 checksum mismatch", "invalid signature", "ENOSPC", "net::ERR_ABORTED"])(
  "does not retry %s",
  async (message) => {
    let calls = 0

    const client = updater(async () => {
      calls++

      throw new Error(message)
    })

    await expect(downloadWindowsUpdate(client)).rejects.toThrow(message)
    expect(calls).toBe(1)
  },
)
