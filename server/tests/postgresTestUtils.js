import "dotenv/config";
import { execSync } from "node:child_process";
import pg from "pg";
import { PrismaClient } from "@prisma/client";
import { ensurePostgresRunning, parseDatabaseUrl } from "../src/db/postgresServer.js";

const { Client } = pg;

function buildSchemaUrl(baseUrl, schemaName) {
  const u = new URL(baseUrl);
  u.searchParams.set("schema", schemaName);
  return u.toString();
}

/**
 * Creates a clean isolated PostgreSQL schema for a test suite, pushes the Prisma
 * schema into it, and returns a connected PrismaClient bound to that schema.
 */
export async function setupTestSchema(schemaName) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schemaName)) {
    throw new Error(`Invalid test schema name: ${schemaName}`);
  }

  await ensurePostgresRunning();
  const conn = parseDatabaseUrl(process.env.DATABASE_URL);
  const testDbUrl = buildSchemaUrl(conn.url, schemaName);

  const client = new Client({
    host: conn.host,
    port: conn.port,
    user: conn.user,
    password: conn.password,
    database: conn.dbName
  });

  await client.connect();
  try {
    const safeIdent = client.escapeIdentifier(schemaName);
    await client.query(`DROP SCHEMA IF EXISTS ${safeIdent} CASCADE;`);
    await client.query(`CREATE SCHEMA ${safeIdent};`);
  } finally {
    await client.end();
  }

  execSync("npx prisma db push --skip-generate --schema=server/prisma/schema.prisma", {
    env: { ...process.env, DATABASE_URL: testDbUrl },
    stdio: "pipe",
    windowsHide: true
  });

  const prisma = new PrismaClient({
    datasources: { db: { url: testDbUrl } }
  });
  await prisma.$connect();

  return { prisma, testDbUrl };
}

/**
 * Disconnects the test PrismaClient and drops its isolated PostgreSQL schema.
 */
export async function teardownTestSchema(prisma, schemaName) {
  if (prisma) {
    await prisma.$disconnect();
  }
  try {
    const conn = parseDatabaseUrl(process.env.DATABASE_URL);
    const client = new Client({
      host: conn.host,
      port: conn.port,
      user: conn.user,
      password: conn.password,
      database: conn.dbName
    });
    await client.connect();
    try {
      const safeIdent = client.escapeIdentifier(schemaName);
      await client.query(`DROP SCHEMA IF EXISTS ${safeIdent} CASCADE;`);
    } finally {
      await client.end();
    }
  } catch {
    // Ignore cleanup errors during test teardown
  }
}
