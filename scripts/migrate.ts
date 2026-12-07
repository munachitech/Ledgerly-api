import fs from 'fs';
import path from 'path';
import { config } from '../src/config';
import { createPool } from '../src/config/database';

(async () => {
  // Migrations run as the OWNER, never as the runtime role.
  const pool = createPool(config.migrationDatabaseUrl);
  const dir = path.join(__dirname, '../src/db/migrations');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    await pool.query(fs.readFileSync(path.join(dir, file), 'utf8'));
    console.log(`applied ${file}`);
  }
  await pool.end();
})();
