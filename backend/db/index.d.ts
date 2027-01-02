export function connectToDatabase(): Promise<void>;
export function applyMigrations(): Promise<void>;
export function prepareSchemaForStartup(
  pool: unknown,
  applyLegacyMigrations: () => Promise<void>
): Promise<{ owner: 'legacy' | 'supabase'; appliedLegacy: boolean }>; 