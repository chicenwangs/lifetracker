// Offline queue (#105, DESIGN §17, D-06). Keep notes + planner adds, ticks and edits wait here when offline
// and sync in order when back online. Conflict rule (owner 2026-11-17): the server wins, the latest edit wins —
// each offline edit carries its `editedAt` timestamp; if the server's copy changed later, the server's version stays.
import { ApiError, patch, post } from './api';

const KEY = 'lt_keep_queue';
const ACT_KEY = 'lt_action_queue';

export type Op = {
	key: string;
	noteId: string | null;
	revision?: number;
	editedAt?: string;
	failed?: boolean;
	payload: Record<string, unknown>;
};

export type ActionOp = {
	key: string;
	method: 'POST' | 'PATCH';
	path: string;
	payload: Record<string, unknown>;
	editedAt: string;
};

const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const notify = () => {
	if (typeof window !== 'undefined') window.dispatchEvent(new Event('lt:queue'));
};

const read = (): Op[] => {
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Op[];
	} catch {
		return [];
	}
};
const write = (q: Op[]) => {
	try {
		if (q.length) localStorage.setItem(KEY, JSON.stringify(q));
		else localStorage.removeItem(KEY);
	} catch {
		/* private mode / full */
	}
	notify();
};

const readActions = (): ActionOp[] => {
	try {
		return JSON.parse(localStorage.getItem(ACT_KEY) ?? '[]') as ActionOp[];
	} catch {
		return [];
	}
};
const writeActions = (q: ActionOp[]) => {
	try {
		if (q.length) localStorage.setItem(ACT_KEY, JSON.stringify(q));
		else localStorage.removeItem(ACT_KEY);
	} catch {
		/* private mode / full */
	}
	notify();
};

export const queued = () => read().filter((o) => !o.failed).length + readActions().length;
/** queued new notes waiting to sync (#547) */
export const queuedNewNotes = (): Op[] => read().filter((o) => o.noteId === null);
/** remove a queued note edit after a direct online save supersedes it (#547) */
export function dropQueued(key: string): void {
	const q = read();
	const next = q.filter((o) => o.key !== key);
	if (next.length !== q.length) write(next);
}
/** is this note's edit still waiting to sync (#286) */
export const noteQueued = (key: string) => read().some((o) => o.key === key);
export const isOffline = (e: unknown) => e instanceof ApiError && e.code === 'offline';
/** worth retrying later: no network, session expired, or the server failed (only a clear 4xx drops an op) */
const keepForLater = (e: unknown) =>
	isOffline(e) ||
	(e instanceof ApiError && (e.status === 401 || e.status === 408 || e.status === 429 || e.status >= 500));

/** one entry per note: a later edit replaces the payload and updates editedAt */
export function enqueue(op: Op): void {
	const q = read();
	const editedAt = op.editedAt ?? nowIso();
	const cur = q.find((o) => o.key === op.key);
	if (cur) {
		cur.payload = { ...cur.payload, ...op.payload };
		cur.editedAt = editedAt;
		cur.failed = op.failed;
	} else q.push({ ...op, editedAt });
	write(q);
}

/** queue a planner add, tick or field edit made while offline (#105) */
export function enqueueAction(op: Omit<ActionOp, 'editedAt'> & { editedAt?: string }): void {
	const q = readActions();
	const editedAt = op.editedAt ?? nowIso();
	const cur = op.method === 'PATCH' ? q.find((o) => o.key === op.key && o.method === 'PATCH') : undefined;
	if (cur) {
		cur.payload = { ...cur.payload, ...op.payload };
		cur.editedAt = editedAt;
	} else q.push({ ...op, editedAt });
	writeActions(q);
}

/** pending offline PATCH fields for an item or block path (survives reloads while offline) */
export function pendingPatch(path: string): Record<string, unknown> | undefined {
	return readActions().find((o) => o.method === 'PATCH' && o.path === path)?.payload;
}

let running: Promise<{ sent: number; copies: number; copyFailed: number; planner: number }> | null = null;
export function flushQueue(): Promise<{ sent: number; copies: number; copyFailed: number; planner: number }> {
	// #577: two tabs share one localStorage queue; the lock lets one flush at a time (the body re-reads the
	// queue once it runs). No locks (http origin, old browser) = today's per-tab guard only.
	const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
	running ??= (locks ? locks.request('lt-flush', flushOnce) : flushOnce()).finally(() => (running = null));
	return running;
}
async function flushOnce(): Promise<{ sent: number; copies: number; copyFailed: number; planner: number }> {
	let sent = 0;
	let copies = 0;
	let copyFailed = 0;
	let planner = 0;
	for (const op of read().filter((o) => !o.failed)) {
		try {
			if (op.noteId)
				await patch(`/api/keep/notes/${op.noteId}`, {
					...op.payload,
					revision: op.revision,
					...(op.editedAt ? { editedAt: op.editedAt } : {}),
				});
			else await post('/api/keep/notes', op.payload);
			sent++;
		} catch (e) {
			if (keepForLater(e)) break; // offline / signed out / server down: keep the rest for next time (#181)
			if (e instanceof ApiError && e.status === 409) {
				const p = op.payload as { title?: string };
				// #629: cap base title at 285 chars so appending " (offline copy)" never exceeds the 300-char schema limit
				const base = (p.title ?? '').slice(0, 285).trimEnd();
				const copyTitle = `${base} (offline copy)`.trim();
				try {
					await post('/api/keep/notes', { ...op.payload, title: copyTitle });
					copies++;
				} catch (copyErr) {
					// #629: do not drop the op or claim a copy was saved if the copy POST failed transiently
					if (keepForLater(copyErr)) break;
					copyFailed++;
					// #629: keep refused text locally (not auto-retried) so the user can open, copy/edit, or delete it on /keep
					const failedOp: Op = {
						key: `failed_${Date.now()}_${Math.random().toString(36).slice(2)}`,
						noteId: null,
						editedAt: op.editedAt,
						failed: true,
						payload: { ...op.payload, title: copyTitle },
					};
					write([...read().filter((o) => o.key !== op.key), failedOp]);
					continue;
				}
			} else if (op.noteId === null) {
				// #629: a refused new note stays on the device as failed (not auto-retried) instead of being dropped
				copyFailed++;
				write(read().map((o) => (o.key === op.key ? { ...o, failed: true } : o)));
				continue;
			}
		}
		write(read().filter((o) => o.key !== op.key));
	}
	for (const op of readActions()) {
		try {
			if (op.method === 'PATCH') await patch(op.path, { ...op.payload, editedAt: op.editedAt });
			else await post(op.path, op.payload);
			planner++;
		} catch (e) {
			if (keepForLater(e)) break;
			// 400/403/404: item was deleted or invalid; drop from queue
		}
		writeActions(readActions().filter((o) => o.key !== op.key));
	}
	return { sent, copies, copyFailed, planner };
}

/** #619: retry the queue every 30 s (and when the tab becomes visible) while online. Returns the stop function. */
export function startQueueRetry(retry: () => void, everyMs = 30_000): () => void {
	const run = () => {
		if (navigator.onLine && queued()) retry();
	};
	const t = setInterval(run, everyMs);
	document.addEventListener('visibilitychange', run);
	return () => {
		clearInterval(t);
		document.removeEventListener('visibilitychange', run);
	};
}

export const wipe = () => {
	write([]);
	writeActions([]);
	try {
		localStorage.removeItem('lt-search-recent');
		sessionStorage.removeItem('lt_add_plan_draft');
		sessionStorage.removeItem('lt_add_note_draft');
	} catch {
		/* private mode */
	}
	if (typeof caches !== 'undefined') void caches.delete('lt-data-v1').catch(() => {});
};

// #313: the wipe waits for a *successful* sign-out. The submit only marks it; the next page that loads signed out
// (after /logout redirected) wipes. A failed sign-out (offline) leaves the user signed in: the mark goes, the queue stays.
const OUT_KEY = 'lt_signing_out';
export const markSignOut = () => {
	try {
		localStorage.setItem(OUT_KEY, '1');
	} catch {
		/* private mode */
	}
};
export const settleSignOut = (signedIn: boolean) => {
	try {
		if (localStorage.getItem(OUT_KEY) === null) return;
		localStorage.removeItem(OUT_KEY);
	} catch {
		return;
	}
	if (!signedIn) wipe();
};
