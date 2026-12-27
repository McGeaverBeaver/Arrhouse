import { randomInt, timingSafeEqual } from 'node:crypto';
import { hash } from './crypto.js';
import { isRestored, localOn, settingUp } from './first.js';

// No 0, O, 1, I or L, so the code is easy to read off a screen.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

let current = '';

function newCode() {
	current = Array.from({ length: 16 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
	const shown = current.match(/.{4}/g)!.join('-');
	console.log(
		`\n=====================================================\n` +
			(isRestored()
				? ` A backup was restored. If you can't sign in the usual way,\n open /auth/local on your site and enter this code:\n\n     ${shown}\n\n It works until an admin has signed in.\n`
				: settingUp()
				? ` Welcome. Open your site and enter this code to set it up:\n\n     ${shown}\n\n The code works once. A new one appears here after that.\n`
				: ` Local login is ON. Sign in at /auth/local with:\n\n     ${shown}\n\n The code works once. Set LOCAL_LOGIN to false and\n restart when signing in works.\n`) +
			`=====================================================\n`
	);
}

export function announceLocalLogin() {
	if (localOn()) newCode();
}

/** There is no limit on tries: a stranger could use it up and keep the owner out. Nobody can guess 16 random letters. */
export function tryCode(input: string): boolean {
	if (!localOn() || !current) return false;
	const given = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
	if (!timingSafeEqual(Buffer.from(hash(given)), Buffer.from(hash(current)))) return false;
	newCode();
	return true;
}
