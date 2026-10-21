import { defineConfig } from 'drizzle-kit';

/**
 * Migrations are generated from the Drizzle schema into `./drizzle`, bundled
 * into `src/db-migrations.generated.ts` by `bun run db:generate`, and applied
 * at boot by `@arki/db/migrate`'s `dbMigrations()` plugin (see `src/app.ts`).
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './drizzle',
  strict: true,
  verbose: true,
});
