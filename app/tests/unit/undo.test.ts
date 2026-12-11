// FEATURES §3 Undo tests.
import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb } from './helpers';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as items from '../../src/lib/server/repo/items';
import * as itemtypes from '../../src/lib/server/repo/itemtypes';
import * as blocks from '../../src/lib/server/repo/blocks';
import * as pages from '../../src/lib/server/repo/pages';
import * as fts from '../../src/lib/server/search';
import { undo, undoable } from '../../src/lib/server/undo';
import { quickAdd } from '../../src/lib/server/quickadd-server';

let me: string;
let user: App.SafeUser;
beforeEach(() => {
	freshDb();
	const row = usersRepo.createWithCalendar({
		username: 'jeremy',
		displayName: 'J',
		passwordHash: 'x',
		role: 'admin',
	});
	me = row.id;
	user = usersRepo.safe(row);
});
const mk = (title = 'Quiz') =>
	undoable(me, 'Add', [], () => {
		const r = items.create(me, items.itemCreateSchema.parse({ title, date: '2026-11-13' }));
		return { result: r, created: [{ t: 'items', id: r.id }] };
	}).result;
const patch = (id: string, p: items.ItemPatch) =>
	undoable(me, 'Move', [{ t: 'items', id }], () => ({ result: items.patch(me, id, p) }));

describe('undo journal', () => {
	it('create -> undo removes it', () => {
		const i = mk();
		undo(me);
		expect(items.getOwn(me, i.id)).toBeUndefined();
	});

	it('move -> undo restores date and time', () => {
		const i = mk();
		patch(i.id, { time: '09:00' });
		patch(i.id, { date: '2026-11-20', time: '14:00' });
		expect(undo(me).label).toBe('Move');
		expect(items.getOwn(me, i.id)).toMatchObject({ date: '2026-11-13', time: '09:00' });
	});

	it('two actions undo in reverse order', () => {
		const i = mk();
		patch(i.id, { title: 'B' });
		patch(i.id, { title: 'C' });
		undo(me);
		expect(items.getOwn(me, i.id)?.title).toBe('B');
		undo(me);
		expect(items.getOwn(me, i.id)?.title).toBe('Quiz');
	});

	it('delete item + steps + blocks -> one undo restores all, links kept', () => {
		const p = mk();
		const s = items.create(me, items.itemCreateSchema.parse({ title: 'step', parentId: p.id }));
		const b = blocks.create(me, { startAt: '2026-11-13T05:00:00Z', itemId: s.id, type: null });
		undoable(me, 'Delete', items.deleteSet(me, p.id), () => ({ result: items.softDelete(me, p.id) }));
		expect(items.getOwn(me, s.id)).toBeUndefined();
		undo(me);
		expect(items.getOwn(me, p.id)).toBeDefined();
		expect(items.getOwn(me, s.id)?.parentId).toBe(p.id);
		expect(blocks.getOwn(me, b.id)?.itemId).toBe(s.id);
	});

	it('refuses when the row changed since, and changes nothing', () => {
		const i = mk();
		patch(i.id, { title: 'B' });
		// a later change outside the journal (e.g. another device's edit in the same row)
		items.patch(me, i.id, { title: 'X' });
		expect(() => undo(me)).toThrow(/can't undo safely|Can't undo safely/i);
		expect(items.getOwn(me, i.id)?.title).toBe('X');
	});

	it('#571 a unique clash on restore is a clean 409, not a 500', () => {
		const i = mk('older action'); // an older journal entry the next undo must still reach
		const t = itemtypes.create(me, { name: 'Old', bg: '#123456', slug: 'reuse' });
		undoable(me, 'Delete type', [{ t: 'item_types' as const, id: t.id }], () => ({
			result: itemtypes.remove(me, t.id, null),
		}));
		itemtypes.create(me, { name: 'New', bg: '#654321', slug: 'reuse' }); // takes the old slug
		expect(() => undo(me)).toThrow(/Can't undo/);
		expect(itemtypes.list(me).map((x) => x.name)).toContain('New'); // nothing was half-written
		// review: the refused entry is retired, so Ctrl+Z reaches the older action instead of stuck forever
		expect(undo(me).label).toBe('Add');
		expect(items.getOwn(me, i.id)).toBeUndefined();
	});

	it('quick add /both = one undo removes item + block', () => {
		const r = quickAdd(user, 'gym tmr 6pm /both', Date.parse('2026-11-13T02:00:00Z'));
		undo(me);
		expect(items.getOwn(me, r.item?.id ?? '')).toBeUndefined();
		expect(blocks.getOwn(me, r.block?.id ?? '')).toBeUndefined();
	});

	it('only my own actions', () => {
		mk();
		const other = usersRepo.createWithCalendar({
			username: 'neina',
			displayName: 'N',
			passwordHash: 'x',
			role: 'member',
		}).id;
		expect(() => undo(other)).toThrow(/Nothing to undo/);
	});

	it('Alt-drag copy: new id, allowlist only (no status, no secret flag), one undo', () => {
		const src = items.create(me, items.itemCreateSchema.parse({ title: 'Trip', date: '2026-11-13', endDate: '2026-11-15', status: 'done', private: true, notes: 'n' }));
		const copy = undoable(me, 'Copy', [], () => {
			const r = items.duplicateTo(me, src.id, '2026-11-20');
			return { result: r, created: [{ t: 'items', id: r.id }] };
		}).result;
		expect(copy.id).not.toBe(src.id);
		expect(copy).toMatchObject({ title: 'Trip', date: '2026-11-20', endDate: '2026-11-22', status: 'todo', private: false, notes: 'n' });
		const b = blocks.create(me, { label: 'Gym', startAt: '2026-11-13T10:00:00Z', endAt: '2026-11-13T11:30:00Z', itemId: null, type: null });
		const bc = blocks.duplicateTo(me, b.id, '2026-11-14T02:00:00Z');
		expect(bc).toMatchObject({ label: 'Gym', startAt: '2026-11-14T02:00:00Z', endAt: '2026-11-14T03:30:00Z' });
		undo(me);
		expect(items.getOwn(me, copy.id)).toBeUndefined();
		expect(items.getOwn(me, src.id)).toBeDefined();
	}); // prettier-ignore

	it('#575 page rename undo re-indexes search, keeps body edits, and coalesces one edit session', () => {
		const p = pages.create(me, { parentId: null, title: 'Kumquat' });
		expect(fts.search(me, 'Kumquat').map((h) => h.id)).toContain(p.id);
		// first save in session "s1"
		undoable(
			me,
			'Rename "Kumquat"',
			[{ t: 'pages', id: p.id, cols: ['title'] }],
			() => ({ result: pages.update(me, p.id, { title: 'Mango' }) }),
			{ coalesceKey: 'title:s1' },
		);
		// pause + continue typing in the same session "s1"
		undoable(
			me,
			'Rename "Mango"',
			[{ t: 'pages', id: p.id, cols: ['title'] }],
			() => ({ result: pages.update(me, p.id, { title: 'Mango smoothie' }) }),
			{ coalesceKey: 'title:s1' },
		);
		// body edit afterwards (bumps revision + blocks, outside title cols)
		pages.update(me, p.id, {
			doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'kept body' }] }] },
		});
		expect(fts.search(me, 'Mango').map((h) => h.id)).toContain(p.id);
		// ONE undo restores original "Kumquat", keeps body text, and re-indexes FTS
		undo(me);
		const after = pages.get(me, p.id, true);
		expect(after.title).toBe('Kumquat');
		expect(JSON.stringify(after.doc)).toContain('kept body');
		expect(fts.search(me, 'Kumquat').map((h) => h.id)).toContain(p.id);
		expect(fts.search(me, 'Mango').map((h) => h.id)).not.toContain(p.id);
	});
});
