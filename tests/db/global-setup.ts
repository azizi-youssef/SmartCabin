import { createServer } from 'node:net';

import type { TestProject } from 'vitest/node';

import { startEmbeddedDatabase } from './harness/database';

/**
 * A TCP port the system will let us bind on 127.0.0.1 right now. A fixed port is not enough:
 * Windows reserves ranges of ports for Hyper-V/WSL at boot (`netsh int ipv4 show
 * excludedportrange protocol=tcp`), and PostgreSQL then fails with "Permission denied".
 * TEST_DB_PORT forces a port when needed.
 */
async function freePort(): Promise<number> {
  const forced = Number(process.env['TEST_DB_PORT']);
  if (Number.isInteger(forced) && forced > 0) return forced;
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => (address && typeof address === 'object' ? resolve(address.port) : reject(new Error('no port'))));
    });
  });
}

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

/**
 * Database for the `db` test project:
 * - TEST_DATABASE_URL set → use that database as is (e.g. local Supabase after `supabase db reset`);
 * - otherwise → a fresh embedded PostgreSQL 17 with a Supabase shim, all migrations and the seed.
 */
export default async function setup(project: TestProject) {
  const external = process.env['TEST_DATABASE_URL'];
  if (external) {
    project.provide('databaseUrl', external);
    return undefined;
  }
  const database = await startEmbeddedDatabase(await freePort(), (line) => console.warn(line));
  project.provide('databaseUrl', database.url);
  return async () => {
    await database.stop();
  };
}
