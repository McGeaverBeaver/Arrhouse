import { queueOf } from '#lib/rights.ts';
import { backupFailed } from './backups.js';
import { reportCount } from './reports.js';
import { problemCount } from './services/activity.js';
import { allRequests, isPending } from './services/seerr.js';

export const waitingCount = () => allRequests().filter(isPending).length;
/** What needs someone: reports, downloads that are stuck and requests to approve, as far as they may do something about them, and for admins a backup that failed. Never waits for a service. */
export function attentionCount({ user, rights }: Pick<App.Locals, 'user' | 'rights'>): number {
	const admin = user?.role === 'admin';
	return (rights.includes('reports') ? reportCount() : 0) + problemCount(queueOf(admin, rights)) + (rights.includes('requests') ? waitingCount() : 0) + Number(admin && backupFailed());
}
