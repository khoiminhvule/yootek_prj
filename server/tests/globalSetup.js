import "dotenv/config";
import { ensurePostgresRunning, stopPostgres } from "../src/db/postgresServer.js";

/**
 * Ensures PostgreSQL is running in the main Vitest coordinator process so worker
 * forks do not start/stop the database mid-suite, and stops it cleanly if started here.
 */
export async function setup() {
  const info = await ensurePostgresRunning();
  return async () => {
    if (info.started) {
      await stopPostgres({ dataDir: info.dataDir });
    }
  };
}
