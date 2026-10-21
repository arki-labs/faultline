/** Postgres schema name. Every Faultline table lives under it. */
export const APP_KEY = 'faultline';

/** DOT app name of the web process; also the OTel `service.name`. */
export const APP_NAME = 'faultline';

/** DOT app name of the worker child process. */
export const WORKER_APP_NAME = 'faultline-worker';
