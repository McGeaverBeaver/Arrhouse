import { backupFailed } from './backups.js';
import { reportCount } from './reports.js';
import { problemCount } from './services/activity.js';
import { allRequests, isPending } from './services/seerr.js';

export const waitingCount = () => allRequests().filter(isPending).length;
/** What needs an admin: reports, downloads that are stuck, requests to approve, and a backup that failed. Never waits for a service. */
export const attentionCount = () => reportCount() + problemCount() + waitingCount() + Number(backupFailed());
