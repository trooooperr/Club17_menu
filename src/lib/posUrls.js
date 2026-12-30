/**
 * Parse comma-separated POS URLs from POS_SOCKET_URL / NEXT_PUBLIC_POS_SOCKET_URL.
 * Supports 1 or multiple POS URLs (e.g. "https://club17.onrender.com,https://club17bill.onrender.com").
 */
export function getPosSocketUrls(fallback = "http://localhost:3000") {
  const raw = process.env.POS_SOCKET_URL || process.env.NEXT_PUBLIC_POS_SOCKET_URL || fallback;
  const list = String(raw || "")
    .split(",")
    .map((u) => u.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return list.length > 0 ? Array.from(new Set(list)) : [fallback];
}

/**
 * Broadcast one or more admin-broadcast events to all configured POS servers in parallel.
 * Never throws or blocks caller on individual server failures.
 * @param {Array<{event: string, [key: string]: any}>} payloads
 * @param {number} timeoutMs
 */
export async function broadcastToPosServers(payloads, timeoutMs = 3000) {
  try {
    const urls = getPosSocketUrls();
    const { io } = await import("socket.io-client");
    await Promise.allSettled(
      urls.map(
        (socketUrl) =>
          new Promise((resolve) => {
            const tempSocket = io(socketUrl, {
              transports: ["websocket"],
              reconnection: false,
              timeout: timeoutMs
            });
            tempSocket.on("connect", () => {
              for (const p of payloads) {
                tempSocket.emit("admin-broadcast", p);
              }
              setTimeout(() => {
                tempSocket.disconnect();
                resolve();
              }, 200);
            });
            tempSocket.on("connect_error", () => resolve());
            setTimeout(resolve, timeoutMs);
          })
      )
    );
  } catch {
    // Non-blocking
  }
}
