// #181: a queued offline op is kept when the server fails or the session expired; only a clear 4xx drops it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	dropQueued,
	enqueue,
	enqueueAction,
	flushQueue,
	markSignOut,
	queued,
	queuedNewNotes,
	settleSignOut,
	startQueueRetry,
} from '../../src/lib/client/offline';

const store = new Map<string, string>();
beforeEach(() => {
	store.clear();
	vi.stubGlobal('localStorage', {
		getItem: (k: string) => store.get(k) ?? null,
		setItem: (k: string, v: string) => store.set(k, v),
		removeItem: (k: string) => store.delete(k),
	});
	vi.stubGlobal('location', { href: '', pathname: '/today', search: '' });
});
const reply = (status: number) =>
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response('{}', { status })),
	);

describe('offline queue flush', () => {
	it('keeps ops on 500 and 401, drops them on 404, sends them on 200', async () => {
		enqueueAction({ key: 'a', method: 'PATCH', path: '/api/items/a', payload: { title: 'x' } });
		for (const s of [500, 401]) {
			reply(s);
			await flushQueue();
			expect(queued()).toBe(1);
		}
		reply(404);
		await flushQueue();
		expect(queued()).toBe(0);
		enqueueAction({ key: 'b', method: 'PATCH', path: '/api/items/b', payload: { title: 'y' } });
		reply(200);
		expect((await flushQueue()).planner).toBe(1);
		expect(queued()).toBe(0);
	});

	// #577: two tabs share one queue; the flush runs under a web lock so they never send the same op twice
	it('runs under the lt-flush lock when the browser has one', async () => {
		const names: string[] = [];
		vi.stubGlobal('navigator', {
			locks: {
				request: (name: string, fn: () => Promise<unknown>) => {
					names.push(name);
					return fn();
				},
			},
		});
		try {
			enqueueAction({ key: 'a', method: 'PATCH', path: '/api/items/a', payload: { title: 'x' } });
			reply(200);
			await flushQueue();
			expect(names).toEqual(['lt-flush']);
			expect(queued()).toBe(0);
		} finally {
			vi.unstubAllGlobals();
		}
	});
});

// #304: a queued note edit the server refused as stale is kept as an offline copy, never reported as plainly sent
describe('stale note edit', () => {
	it('409 on the queued PATCH posts an (offline copy) and counts it as a copy, not as sent', async () => {
		enqueue({ key: 'n1', noteId: 'kn_1', revision: 1, payload: { title: 'T', body: 'OFFLINE-B' } });
		const calls: string[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (u: string, init: { method: string; body: string }) => {
				calls.push(`${init.method} ${u} ${init.body}`);
				return new Response('{}', { status: init.method === 'PATCH' ? 409 : 201 });
			}),
		);
		const r = await flushQueue();
		expect(r).toMatchObject({ sent: 0, copies: 1 });
		expect(calls[1]).toContain('(offline copy)');
		expect(queued()).toBe(0);
	});

	it('does not count or drop a conflict copy when the copy POST fails with 500 (#629)', async () => {
		enqueue({ key: 'k1', noteId: 'k1', revision: 1, payload: { title: 'Mine' } });
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string) => {
				if (url.endsWith('/k1'))
					return new Response(JSON.stringify({ message: 'conflict' }), { status: 409 });
				return new Response(JSON.stringify({ code: 'internal', message: 'Something broke' }), {
					status: 500,
				});
			}),
		);
		const r = await flushQueue();
		expect(r).toMatchObject({ sent: 0, copies: 0 });
		expect(queued()).toBe(1);
	});

	it('caps long title at 300 chars on 409 offline copy and dropQueued removes superseded draft (#629 #547)', async () => {
		const longTitle = 'A'.repeat(295);
		enqueue({ key: 'k2', noteId: 'k2', revision: 1, payload: { title: longTitle } });
		let postedTitle = '';
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string, init?: RequestInit) => {
				if (url.endsWith('/k2'))
					return new Response(JSON.stringify({ message: 'conflict' }), { status: 409 });
				postedTitle = (JSON.parse(String(init?.body)) as { title: string }).title;
				return new Response(JSON.stringify({ note: { id: 'kn_copy' } }), { status: 201 });
			}),
		);
		const r = await flushQueue();
		expect(r).toMatchObject({ sent: 0, copies: 1, copyFailed: 0 });
		expect(postedTitle.length).toBeLessThanOrEqual(300);
		expect(postedTitle.endsWith('(offline copy)')).toBe(true);

		enqueue({ key: 'new_1', noteId: null, payload: { title: 'Draft' } });
		expect(queued()).toBe(1);
		dropQueued('new_1');
		expect(queued()).toBe(0);
	});

	it('keeps a 4xx refused conflict copy as a local failed note without auto-retrying it (#629)', async () => {
		enqueue({
			key: 'k3',
			noteId: 'k3',
			revision: 1,
			payload: { title: 'LostText', body: 'important offline text' },
		});
		let copyPosts = 0;
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string) => {
				if (url.endsWith('/k3')) return new Response('{"message":"conflict"}', { status: 409 });
				copyPosts++;
				return new Response('{"message":"bad"}', { status: 400 });
			}),
		);
		const r1 = await flushQueue();
		expect(r1).toMatchObject({ sent: 0, copies: 0, copyFailed: 1 });
		expect(queued()).toBe(0); // not counted as pending retry
		const local = queuedNewNotes();
		expect(local).toHaveLength(1);
		expect(local[0]).toMatchObject({
			noteId: null,
			failed: true,
			payload: { title: 'LostText (offline copy)', body: 'important offline text' },
		});
		// a subsequent flush does not retry the failed copy
		const r2 = await flushQueue();
		expect(r2).toMatchObject({ sent: 0, copies: 0, copyFailed: 0 });
		expect(copyPosts).toBe(1);
	});

	it('keeps a re-edited failed new note on the device when a 4xx flush refuses it again (#629)', async () => {
		enqueue({
			key: 'failed_new_1',
			noteId: null,
			failed: true,
			payload: { title: 'Kept', body: 'first draft' },
		});
		// reopening the failed note offline and editing re-enqueues the same key without failed
		enqueue({
			key: 'failed_new_1',
			noteId: null,
			payload: { title: 'Kept', body: 'edited offline draft' },
		});
		expect(queued()).toBe(1);
		let posts = 0;
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				posts++;
				return new Response('{"message":"bad"}', { status: 400 });
			}),
		);
		const r1 = await flushQueue();
		expect(r1).toMatchObject({ sent: 0, copies: 0, copyFailed: 1 });
		expect(queued()).toBe(0);
		const local = queuedNewNotes();
		expect(local).toHaveLength(1);
		expect(local[0]).toMatchObject({
			key: 'failed_new_1',
			noteId: null,
			failed: true,
			payload: { title: 'Kept', body: 'edited offline draft' },
		});
		// a subsequent flush does not retry it
		const r2 = await flushQueue();
		expect(r2).toMatchObject({ sent: 0, copies: 0, copyFailed: 0 });
		expect(posts).toBe(1);
	});
});

// #313: a sign-out that never reached the server must not wipe the queue
describe('sign-out wipe', () => {
	const add = () => enqueueAction({ key: 'a', method: 'POST', path: '/api/items', payload: { title: 'x' } });
	it('keeps the queue when still signed in after the sign-out attempt', () => {
		add();
		markSignOut();
		settleSignOut(true);
		expect(queued()).toBe(1);
		settleSignOut(false); // mark is gone: a later signed-out load (session expiry) does not wipe either
		expect(queued()).toBe(1);
	});
	it('wipes once the next page loads signed out', () => {
		add();
		localStorage.setItem('lt-search-recent', '["secret"]');
		markSignOut();
		settleSignOut(false);
		expect(queued()).toBe(0);
		expect(localStorage.getItem('lt-search-recent')).toBeNull();
	});
});

// #619: a queued op is retried every 30 s while online (the server can come back without an online event)
describe('queue retry', () => {
	it('startQueueRetry retries every 30 s while online and stops cleanly', async () => {
		vi.useFakeTimers();
		vi.stubGlobal('navigator', { onLine: true });
		vi.stubGlobal('document', { addEventListener: () => {}, removeEventListener: () => {} });
		try {
			enqueueAction({ key: 'a', method: 'PATCH', path: '/api/items/a', payload: { title: 'x' } });
			let calls = 0;
			const stop = startQueueRetry(() => calls++);
			await vi.advanceTimersByTimeAsync(90_000);
			expect(calls).toBe(3);
			stop();
			await vi.advanceTimersByTimeAsync(60_000);
			expect(calls).toBe(3);
		} finally {
			vi.useRealTimers();
			vi.unstubAllGlobals();
		}
	});
});
