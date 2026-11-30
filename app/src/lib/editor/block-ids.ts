// Card 30 (D-V4-46): compact block identity for page to-do reminders. `source_id` is `<pageId>:<nodeId>`
// and the reminders API caps sourceId at 40 chars; a page id is 19 chars, so a node id is 8.
import type { ReminderDTO } from '$lib/types';

export const NODE_ID = /^[a-z0-9]{8}$/;
export const todoSourceId = (pageId: string, nodeId: string) => `${pageId}:${nodeId}`;

/** a fresh 8-char base36 id (same shape the server accepts) */
export function newNodeId(): string {
	const bytes = new Uint8Array(6);
	crypto.getRandomValues(bytes);
	return Array.from(bytes, (b) => b.toString(36).padStart(2, '0'))
		.join('')
		.slice(0, 8);
}

/** the chip's label in the owner's zone: `🔔 Fri 09:00` (DESIGN §2.9) */
export function chipLabel(dueAt: string, tz: string): string {
	const d = new Date(dueAt);
	const wd = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: tz }).format(d);
	const hm = new Intl.DateTimeFormat('en-GB', {
		hour: '2-digit',
		minute: '2-digit',
		hour12: false,
		timeZone: tz,
	}).format(d);
	return `🔔 ${wd} ${hm}`;
}

/** which reminder the one chip shows: the earliest open one, else the latest cancelled (the struck chip) */
export function chipReminder(list: ReminderDTO[]): ReminderDTO | undefined {
	const open = list
		.filter((r) => r.status === 'scheduled' || r.status === 'processing')
		.sort((a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? ''));
	if (open.length) return open[0];
	return list.find((r) => r.status === 'cancelled');
}
