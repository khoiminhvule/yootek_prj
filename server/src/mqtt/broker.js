import net from "node:net";
import aedesMod from "aedes";

/**
 * Starts an embedded Aedes MQTT TCP broker on localhost (or 0.0.0.0) without external services.
 */
export async function startEmbeddedBroker({ port = 1883, host = "127.0.0.1" } = {}) {
  const aedes = aedesMod.createBroker ? aedesMod.createBroker() : new aedesMod();
  const server = net.createServer(aedes.handle);

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;

  async function close() {
    await new Promise((resolve) => {
      aedes.close(() => {
        server.close(() => resolve());
      });
    });
  }

  return {
    aedes,
    server,
    port: actualPort,
    url: `mqtt://${host === "0.0.0.0" ? "127.0.0.1" : host}:${actualPort}`,
    clientCount: () => aedes.connectedClients,
    close
  };
}
