// Local development PostgreSQL without Docker (embedded-postgres). Data lives in ./.pgdata.
// Production and Docker setups use the official postgres image instead (see compose.yml).
import { existsSync } from 'node:fs';
import EmbeddedPostgres from 'embedded-postgres';

const databaseDir = './.pgdata';
const pg = new EmbeddedPostgres({
  databaseDir,
  user: 'kstuppl',
  password: 'local_password',
  port: 5432,
  persistent: true,
  // UTF-8 is required for Amharic, Tigrinya and other Ethiopic-script content.
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
});

if (!existsSync(`${databaseDir}/PG_VERSION`)) await pg.initialise();
await pg.start();

const client = pg.getPgClient();
await client.connect();
for (const name of ['kstuppl', 'kstuppl_test']) {
  const { rows } = await client.query('SELECT pg_encoding_to_char(encoding) AS encoding FROM pg_database WHERE datname = $1', [name]);
  if (!rows.length) {
    await client.query(`CREATE DATABASE ${name} ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0`);
    console.log(`created database ${name} (UTF8)`);
  } else if (rows[0].encoding !== 'UTF8') {
    console.warn(`WARNING: database ${name} uses ${rows[0].encoding}; Ethiopic text requires UTF8. See README "Database encoding".`);
  } else console.log(`database ${name} ready (UTF8)`);
}
await client.end();
console.log('postgres listening on 127.0.0.1:5432');
setInterval(() => {}, 60_000);
