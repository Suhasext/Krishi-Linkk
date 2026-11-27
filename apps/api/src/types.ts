import type { Logger } from 'pino';
import type { AppConfig } from './config';

export interface AppDeps {
  config: AppConfig;
  logger: Logger;
}
