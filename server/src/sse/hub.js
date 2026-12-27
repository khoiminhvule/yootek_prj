/**
 * Server-Sent Events (SSE) hub powering GET /api/devices/events.
 * Broadcasts live device/gateway/diorama updates and periodic heartbeats.
 */

export function createSseHub({ heartbeatMs = 15000 } = {}) {
  const clients = new Set();

  function handler(req, res) {
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    res.write(": connected\n\n");

    const client = { res, timer: null, cleanup: null };

    const cleanup = () => {
      if (client.timer) {
        clearInterval(client.timer);
        client.timer = null;
      }
      clients.delete(client);
    };
    client.cleanup = cleanup;

    client.timer = setInterval(() => {
      if (res.destroyed || res.writableEnded) {
        cleanup();
        return;
      }
      if (res.writableLength > 64 * 1024) return;
      try {
        res.write(": heartbeat\n\n");
      } catch {
        cleanup();
      }
    }, heartbeatMs);
    client.timer.unref?.();

    clients.add(client);

    req.on("close", cleanup);
    res.on("close", cleanup);
    res.on("error", cleanup);
  }

  function emit(event, data) {
    if (clients.size === 0) return;
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of [...clients]) {
      const { res } = client;
      if (res.destroyed || res.writableEnded) {
        client.cleanup?.();
        continue;
      }
      if (res.writableLength > 64 * 1024) {
        continue;
      }
      try {
        res.write(frame);
      } catch {
        client.cleanup?.();
      }
    }
  }

  function closeAll() {
    for (const client of [...clients]) {
      if (client.timer) {
        clearInterval(client.timer);
        client.timer = null;
      }
      if (!client.res.destroyed && !client.res.writableEnded) {
        try {
          client.res.end();
        } catch {
          // ignore close errors
        }
      }
      clients.delete(client);
    }
  }

  function clientCount() {
    return clients.size;
  }

  return { handler, emit, broadcast: emit, closeAll, clientCount };
}
