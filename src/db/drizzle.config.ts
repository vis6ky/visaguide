import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';
import { resolveDatabaseMigrationConfig } from './config.ts';

dotenv.config();

const migrationConfig = resolveDatabaseMigrationConfig(process.env);

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: migrationConfig.credentials,
  verbose: true,
});
