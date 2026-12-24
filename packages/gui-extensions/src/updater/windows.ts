import { Predicate } from "effect"
import type { AppUpdater } from "electron-updater"

type Client = Pick<AppUpdater, "requestHeaders" | "disableDifferentialDownload" | "downloadUpdate">

function unavailable(error: Error) {
  const code = "code" in error && Predicate.isString(error.code) ? error.code : ""

  if (/^(EAI_AGAIN|ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EPIPE)$/.test(code)) return true

  if (/^HTTP_ERROR_(403|404|408|429|5\d\d)$/.test(code)) return true

  if (/^Cannot download "[^"]+", status (403|404|408|429|5\d\d):/.test(error.message)) return true

  if (
    /^net::ERR_(CONNECTION_\w+|NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE|NETWORK_CHANGED|TIMED_OUT|FAILED|EMPTY_RESPONSE|INCOMPLETE_CHUNKED_ENCODING|HTTP2_PROTOCOL_ERROR|CONTENT_LENGTH_MISMATCH)\b/.test(
      error.message,
    )
  )
    return true

  return error.message === "Request timed out" || error.message === "Request has been aborted by the server"
}

export async function downloadWindowsUpdate(client: Client) {
  try {
    return await client.downloadUpdate()
  } catch (error) {
    if (!(error instanceof Error) || !unavailable(error)) throw error
  }

  // The prod feed redirects ordinary GETs to GitHub but serves byte ranges locally.
  // Request the whole file once, keeping the same update metadata and integrity checks.
  const headers = client.requestHeaders
  const disabled = client.disableDifferentialDownload

  try {
    client.requestHeaders = { ...headers, Range: "bytes=0-" }
    client.disableDifferentialDownload = true

    return await client.downloadUpdate()
  } finally {
    client.requestHeaders = headers
    client.disableDifferentialDownload = disabled
  }
}
