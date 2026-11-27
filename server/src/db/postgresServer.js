import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import net from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import pg from "pg";

const { Client } = pg;

export const DEFAULT_DATABASE_URL =
  "postgresql://postgres:postgres@127.0.0.1:5432/yootek_stem?schema=public";

let bootLock = null;

/**
 * Parses a PostgreSQL connection string into host, port, user, password, and database name.
 */
export function parseDatabaseUrl(url = process.env.DATABASE_URL || DEFAULT_DATABASE_URL) {
  const normalized = url && url.startsWith("postgres") ? url : DEFAULT_DATABASE_URL;
  const parsed = new URL(normalized);
  return {
    url: normalized,
    host: parsed.hostname || "127.0.0.1",
    port: Number(parsed.port || 5432),
    user: decodeURIComponent(parsed.username || "postgres"),
    password: decodeURIComponent(parsed.password || "postgres"),
    dbName: parsed.pathname.replace(/^\//, "") || "yootek_stem",
    schema: parsed.searchParams.get("schema") || "public"
  };
}

/**
 * Checks whether a TCP port is currently accepting connections.
 */
export function isPortOpen(host, port, timeoutMs = 500) {
  return new Promise((resolveOpen) => {
    const socket = net.createConnection({ host, port });
    let settled = false;

    const finish = (open) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolveOpen(open);
    };

    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

async function resolvePgBinaries() {
  try {
    const mod = await import("@embedded-postgres/windows-x64");
    if (existsSync(mod.initdb) && existsSync(mod.pg_ctl)) {
      return {
        initdb: mod.initdb,
        pg_ctl: mod.pg_ctl,
        postgres: mod.postgres,
        binDir: dirname(mod.pg_ctl)
      };
    }
  } catch {
    // Fallback to direct node_modules path below
  }

  const binDir = resolve("node_modules/@embedded-postgres/windows-x64/native/bin");
  const initdb = resolve(binDir, "initdb.exe");
  const pg_ctl = resolve(binDir, "pg_ctl.exe");
  const postgres = resolve(binDir, "postgres.exe");

  if (!existsSync(initdb) || !existsSync(pg_ctl)) {
    throw new Error(
      `PostgreSQL binaries not found at ${binDir}. Run "npm install embedded-postgres pg" first.`
    );
  }
  return { initdb, pg_ctl, postgres, binDir };
}

function readTailLog(logFile, lines = 20) {
  if (!existsSync(logFile)) return "";
  try {
    const content = readFileSync(logFile, "utf8");
    return content.split(/\r?\n/).slice(-lines).join("\n").trim();
  } catch {
    return "";
  }
}

function runPgCtlStart(pgCtlBin, args, env) {
  return new Promise((resolveStart, rejectStart) => {
    // On Windows, detached: false + windowsHide: true passes CREATE_NO_WINDOW so
    // pg_ctl -> cmd.exe -> postgres.exe runs in an isolated invisible console immune
    // to parent Ctrl+C without spawning a visible conhost.exe window; Unix keeps setsid.
    const child = spawn(pgCtlBin, args, {
      detached: process.platform !== "win32",
      windowsHide: true,
      stdio: "ignore",
      env
    });

    child.once("error", rejectStart);
    child.once("close", (code, signal) => {
      if (code === 0) {
        resolveStart();
      } else {
        rejectStart(new Error(`pg_ctl exited with code=${code} signal=${signal ?? "none"}`));
      }
    });
  });
}

async function ensureDatabaseExists({ host, port, user, password, dbName }) {
  const transientCodes = new Set(["57P03", "ECONNRESET", "ECONNREFUSED"]);
  const maxAttempts = 5;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const client = new Client({
      host,
      port,
      user,
      password,
      database: "postgres"
    });

    let retry = false;
    try {
      await client.connect();
      const check = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
      if (check.rowCount === 0) {
        await client.query(`CREATE DATABASE ${client.escapeIdentifier(dbName)}`);
      }
      return;
    } catch (err) {
      if (transientCodes.has(err?.code) && attempt < maxAttempts) {
        retry = true;
      } else {
        throw err;
      }
    } finally {
      await client.end().catch(() => {});
    }

    if (retry) {
      await new Promise((r) => setTimeout(r, 250 * attempt));
    }
  }
}

/**
 * Ensures the persistent local PostgreSQL cluster is initialized, running on port,
 * and that the target database exists. Safe to call repeatedly.
 */
export async function ensurePostgresRunning(options = {}) {
  if (bootLock) {
    return bootLock;
  }

  const run = async () => {
    const conn = parseDatabaseUrl(options.databaseUrl ?? process.env.DATABASE_URL);
    const host = options.host ?? conn.host;
    const port = options.port ?? conn.port;
    const dbName = options.dbName ?? conn.dbName;
    const dataDir = resolve(options.dataDir ?? "server/data/pgdata");
    const logFile = resolve(dataDir, "postgres.log");

    let started = false;
    let open = await isPortOpen(host, port);
    if (!open) {
      const isLocal = host === "127.0.0.1" || host === "localhost" || host === "::1";
      if (!isLocal) {
        throw new Error(`Remote PostgreSQL at ${host}:${port} is unreachable.`);
      }

      const bins = await resolvePgBinaries();
      mkdirSync(dataDir, { recursive: true });

      if (!existsSync(resolve(dataDir, "PG_VERSION"))) {
        execFileSync(
          bins.initdb,
          ["-D", dataDir, "-U", conn.user || "postgres", "-A", "trust", "-E", "UTF8", "--no-locale"],
          {
            stdio: "pipe",
            windowsHide: true,
            env: { ...process.env, LC_MESSAGES: "C" }
          }
        );
      }

      const pidFile = resolve(dataDir, "postmaster.pid");
      if (existsSync(pidFile)) {
        try {
          const firstLine = readFileSync(pidFile, "utf8").split(/\r?\n/)[0]?.trim();
          const pid = Number(firstLine);
          let alive = false;
          if (Number.isInteger(pid) && pid > 0) {
            try {
              process.kill(pid, 0);
              alive = true;
            } catch (err) {
              alive = err?.code === "EPERM";
            }
          }
          if (!alive) {
            unlinkSync(pidFile);
          }
        } catch {
          // Ignore if another process still holds lock; pg_ctl below will surface status
        }
      }

      try {
        await runPgCtlStart(
          bins.pg_ctl,
          ["-D", dataDir, "-l", logFile, "-o", `-p ${port} -F`, "start", "-w"],
          { ...process.env, LC_MESSAGES: "C" }
        );
        started = true;
      } catch (err) {
        const tail = readTailLog(logFile);
        throw new Error(
          `Failed to start local PostgreSQL cluster at ${dataDir}: ${err.message}${tail ? `\n${tail}` : ""}`
        );
      }

      open = await isPortOpen(host, port, 1500);
      if (!open) {
        const tail = readTailLog(logFile);
        throw new Error(
          `PostgreSQL started via pg_ctl but ${host}:${port} is not accepting connections.${tail ? `\n${tail}` : ""}`
        );
      }
    }

    await ensureDatabaseExists({
      host,
      port,
      user: conn.user,
      password: conn.password,
      dbName
    });

    return { host, port, dbName, dataDir, logFile, started };
  };

  bootLock = run().finally(() => {
    bootLock = null;
  });
  return bootLock;
}

/**
 * Stops the persistent local PostgreSQL cluster cleanly if running.
 */
export async function stopPostgres({ dataDir = resolve("server/data/pgdata") } = {}) {
  const absDir = resolve(dataDir);
  if (!existsSync(resolve(absDir, "postmaster.pid"))) {
    return { stopped: false, reason: "not running" };
  }
  const bins = await resolvePgBinaries();
  try {
    execFileSync(bins.pg_ctl, ["-D", absDir, "stop", "-m", "fast"], {
      stdio: "pipe",
      windowsHide: true
    });
    return { stopped: true, dataDir: absDir };
  } catch (err) {
    return { stopped: false, reason: err.message };
  }
}

/**
 * Checks pg_ctl status for the persistent local PostgreSQL cluster.
 */
export async function statusPostgres({ dataDir = resolve("server/data/pgdata") } = {}) {
  const absDir = resolve(dataDir);
  if (!existsSync(resolve(absDir, "PG_VERSION"))) {
    return { initialized: false, running: false, dataDir: absDir };
  }
  const bins = await resolvePgBinaries();
  try {
    const output = execFileSync(bins.pg_ctl, ["-D", absDir, "status"], {
      encoding: "utf8",
      windowsHide: true
    });
    return { initialized: true, running: true, dataDir: absDir, output: output.trim() };
  } catch (err) {
    return {
      initialized: true,
      running: false,
      dataDir: absDir,
      output: String(err.stdout || err.stderr || err.message).trim()
    };
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const cmd = (process.argv[2] || "start").toLowerCase();
  const handle = async () => {
    if (cmd === "start") {
      const info = await ensurePostgresRunning();
      console.log(
        `[postgres] Ready at ${info.host}:${info.port}/${info.dbName} (dataDir=${info.dataDir})`
      );
    } else if (cmd === "stop") {
      const res = await stopPostgres();
      console.log("[postgres] Stop result:", res);
    } else if (cmd === "status") {
      const res = await statusPostgres();
      console.log("[postgres] Status:", res);
    } else {
      console.error(`Unknown command "${cmd}". Use: start | stop | status`);
      process.exitCode = 1;
    }
  };

  handle().catch((err) => {
    console.error("[postgres] Error:", err);
    process.exitCode = 1;
  });
}
