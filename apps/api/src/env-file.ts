import { config as loadDotenv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

/** Loads the repo-root .env. Both src/ and dist/ sit three levels below the repo root. */
export function loadEnvFile(): void {
  const here = path.dirname(fileURLToPath(import.meta.url));
  loadDotenv({ path: path.resolve(here, '../../../.env'), quiet: true });
}
