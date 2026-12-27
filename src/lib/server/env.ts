import process from 'node:process';
import { accessSync, constants, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

/** Everything the app keeps lives in this one folder, so backing it up is enough. */
export const CONFIG_DIR = resolve(process.env.CONFIG_DIR || (process.env.NODE_ENV === 'production' ? '/config' : './config'));
try {
	mkdirSync(CONFIG_DIR, { recursive: true });
	accessSync(CONFIG_DIR, constants.W_OK);
} catch {
	console.error(`Can't write to ${CONFIG_DIR}. Make that folder belong to the user the container runs as (${process.getuid?.()}:${process.getgid?.()}).`);
	process.exit(1);
}

/** Local login, for when signing in is broken. Off unless it is exactly "true". */
export const LOCAL_LOGIN = process.env.LOCAL_LOGIN?.trim().toLowerCase() === 'true';

/** Optional. The email address of the one admin who manages the site's settings and gives parts of that to others. */
export const OWNER = process.env.OWNER?.trim().toLowerCase() ?? '';

/** Optional. Encrypts saved keys; without it a key file is created in CONFIG_DIR. */
export const APP_SECRET = process.env.APP_SECRET || '';

/** Set by demo/front.ts for the public demo, and by nothing else. */
export const DEMO = process.env.ARRHOUSE_DEMO === 'true';
/** The domain in example addresses. */
export const EXAMPLE = DEMO ? 'arrhouse.app' : 'example.com';
