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

    const client = { res, timer: null };
    client.timer = setInterval(() => {
      if (!res.writableEnded) {
        res.write(": heartbeat\n\n");
      }
    }, heartbeatMs);
    client.timer.unref?.();

    clients.add(client);

    const cleanup = () => {
      if (client.timer) {
        clearInterval(client.timer);
        client.timer = null;
      }
      clients.delete(client);
    };

    req.on("close", cleanup);
    res.on("close", cleanup);
  }

  function emit(event, data) {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of clients) {
      if (!client.res.writableEnded) {
        client.res.write(frame);
      }
    }
  }

  function closeAll() {
    for (const client of [...clients]) {
      if (client.timer) {
        clearInterval(client.timer);
        client.timer = null;
      }
      if (!client.res.writableEnded) {
        client.res.end();
      }
      clients.delete(client);
    }
  }

  function clientCount() {
    return clients.size;
  }

  return { handler, emit, closeAll, clientCount };
}
