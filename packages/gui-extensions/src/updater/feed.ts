/** Public OhMyCode update feed. Each installation channel stays isolated. */
export function updateFeed(channel: "local" | "dev" | "beta" | "prod") {
  return {
    provider: "generic" as const,
    // The update server returns the entire installer for multipart ranges. Request each changed range separately.
    useMultipleRangeRequest: false,
    url: `https://ohmylama.ru/api/uploads/ohmycode-updates/${channel}`,
    channel: "latest",
  }
}
