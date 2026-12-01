// Card 31 (D-V4-47, DESIGN §2.1): a page cover is an uploaded inline image referenced as `page_cover`,
// read by a shared viewer, kept by gc, released by replace/remove/purge and restored by the undo journal.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freshDb } from './helpers';
import * as usersRepo from '../../src/lib/server/repo/users';
import * as pages from '../../src/lib/server/repo/pages';
import * as attachments from '../../src/lib/server/attachments';
import * as shares from '../../src/lib/server/repo/shares';
import * as dbs from '../../src/lib/server/repo/databases';
import * as duplicate from '../../src/lib/server/repo/duplicate';
import { undo } from '../../src/lib/server/undo';

let me: string;
let other: string;
let dir: string;
const PNG = Buffer.concat([
	Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
	Buffer.alloc(64, 1),
]);
const DAY = 86_400_000;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'lt-cover-'));
	freshDb({ UPLOAD_DIR: dir, MAX_UPLOAD_BYTES: '4096' });
	const u = (username: string) =>
		usersRepo.createWithCalendar({ username, displayName: username, passwordHash: 'x', role: 'member' });
	me = u('jeremy').id;
	other = u('neina').id;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const upload = (owner = me, name = 'cover.png') =>
	attachments.save(owner, new Blob([new Uint8Array(PNG)]).stream(), name, PNG.length);
const doc = (...content: unknown[]) => ({ type: 'doc' as const, content });
const para = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const page = () => pages.create(me, pages.createSchema.parse({ title: 'Cover page' }));
const ref = (pageId: string) => attachments.refId('page_cover', pageId);

describe('card 31 · page cover image', () => {
	it('C2 the cover kinds are exactly the inline images, and a non-image cannot be set', async () => {
		expect([...attachments.INLINE_EXT].sort()).toEqual(['gif', 'jpeg', 'jpg', 'png', 'webp']);
		expect(attachments.isInlineName('photo.JPG')).toBe(true);
		expect(attachments.isInlineName('notes.txt')).toBe(false);
		const p = page();
		const txt = await attachments.save(
			me,
			new Blob([new Uint8Array(Buffer.from('hello'))]).stream(),
			'notes.txt',
			5,
		);
		expect(() => pages.setCover(me, p.id, { coverAttachmentId: txt.id })).toThrow(/PNG, JPG/);
		expect(pages.get(me, p.id).coverAttachmentId).toBeNull();
	});

	it('C2 C7 C9 setting stores the id + page_cover ref, get returns it, and Undo restores both without the old revision', async () => {
		const p = page();
		const a = await upload();
		const set = pages.setCover(me, p.id, { coverAttachmentId: a.id });
		expect(set.page.coverAttachmentId).toBe(a.id);
		expect(set.undo.label).toBe('Cover set');
		expect(ref(p.id)).toBeTruthy();
		expect(pages.get(me, p.id).coverAttachmentId).toBe(a.id);
		expect(attachments.readable(me, a.id).inline).toBe(true);

		const refA = ref(p.id);
		const beforeChange = pages.get(me, p.id).revision;
		const b = await upload();
		const changed = pages.setCover(me, p.id, { coverAttachmentId: b.id });
		expect(changed.undo.label).toBe('Cover changed');
		const afterChange = pages.get(me, p.id).revision;
		expect(afterChange).toBe(beforeChange + 1);
		expect(ref(p.id)).not.toBe(refA); // replace = new ref, the old one released

		undo(me, changed.undo.id);
		const back = pages.get(me, p.id);
		expect(back.coverAttachmentId).toBe(a.id);
		expect(ref(p.id)).toBe(refA); // the previous ref is back
		expect(back.revision).toBe(afterChange); // D-V4-22: the revision is not rolled back
		expect(attachments.readable(me, a.id).inline).toBe(true);

		const removed = pages.setCover(me, p.id, { coverAttachmentId: null });
		expect(removed.undo.label).toBe('Cover removed');
		expect(pages.get(me, p.id).coverAttachmentId).toBeNull();
		expect(ref(p.id)).toBeNull();
		undo(me, removed.undo.id);
		expect(pages.get(me, p.id).coverAttachmentId).toBe(a.id);
		expect(ref(p.id)).toBe(refA);
	});

	it('C5 gc keeps a referenced cover, a plain doc save keeps the ref, replace/remove/purge release it', async () => {
		const p = page();
		const a = await upload();
		pages.setCover(me, p.id, { coverAttachmentId: a.id });
		attachments.gc(Date.now() + 8 * DAY);
		expect(attachments.readable(me, a.id).inline).toBe(true);

		// a normal block save rewrites page_block refs only
		pages.update(me, p.id, { doc: doc(para('hello')) });
		expect(ref(p.id)).toBeTruthy();
		expect(pages.get(me, p.id).coverAttachmentId).toBe(a.id);

		// replace: the old file loses its last ref and gc removes it, the new one stays
		const b = await upload();
		pages.setCover(me, p.id, { coverAttachmentId: b.id });
		attachments.gc(Date.now() + 8 * DAY);
		expect(() => attachments.readable(me, a.id)).toThrow(/Not found/);
		expect(attachments.readable(me, b.id).inline).toBe(true);

		// remove: the current file is released too
		pages.setCover(me, p.id, { coverAttachmentId: null });
		attachments.gc(Date.now() + 8 * DAY);
		expect(() => attachments.readable(me, b.id)).toThrow(/Not found/);

		// purgeTrash drops the page's page_cover ref and gc then removes the file
		const p2 = page();
		const c = await upload();
		pages.setCover(me, p2.id, { coverAttachmentId: c.id });
		pages.trash(me, p2.id);
		pages.purgeTrash(Date.now() + 31 * DAY);
		expect(ref(p2.id)).toBeNull();
		attachments.gc(Date.now() + 8 * DAY);
		expect(() => attachments.readable(me, c.id)).toThrow(/Not found/);
	});

	it('C6 a view-only share reads the cover through the page, and an editor may set their own image', async () => {
		const p = page();
		const a = await upload();
		pages.setCover(me, p.id, { coverAttachmentId: a.id });
		shares.put('page', me, p.id, { username: 'neina', permission: 'view' });
		expect(attachments.readable(other, a.id).inline).toBe(true);
		expect(pages.get(me, p.id, false, other).coverAttachmentId).toBe(a.id);

		// an edit-share user can replace it with a file they own; the ref then names that owner
		shares.put('page', me, p.id, { username: 'neina', permission: 'edit' });
		const theirs = await upload(other, 'their.png');
		const set = pages.setCover(me, p.id, { coverAttachmentId: theirs.id }, other);
		expect(set.page.coverAttachmentId).toBe(theirs.id);
		expect(attachments.readable(other, theirs.id).inline).toBe(true);
		expect(attachments.readable(me, theirs.id).inline).toBe(true);
	});

	it('C8 a record page cover becomes the gallery row coverId', async () => {
		const db = dbs.create(me, { pageId: null, title: 'Cover gallery' });
		const rec = dbs.addRecord(me, db.id);
		const pageId = dbs.recordPage(me, rec.id);
		const a = await upload();
		pages.setCover(me, pageId, { coverAttachmentId: a.id });
		expect(dbs.get(me, db.id).rows.find((r) => r.id === rec.id)?.coverId).toBe(a.id);
		expect(dbs.getRecord(me, rec.id).row.coverId).toBe(a.id);
		pages.setCover(me, pageId, { coverAttachmentId: null });
		expect(dbs.get(me, db.id).rows.find((r) => r.id === rec.id)?.coverId).toBeNull();
	});

	it('C5 C6 a foreign id is 404 before the kind check, and only a page_block/page_cover ref opens a foreign file', async () => {
		const p = page();
		shares.put('page', me, p.id, { username: 'neina', permission: 'edit' });
		const mine = await attachments.save(
			me,
			new Blob([new Uint8Array(Buffer.from('hello'))]).stream(),
			'private.txt',
			5,
		);
		// a foreign non-image gets the same 404 as any foreign id; my own non-image is a 400
		expect(() => pages.setCover(me, p.id, { coverAttachmentId: mine.id }, other)).toThrow(/Not found/);
		expect(() => pages.setCover(me, p.id, { coverAttachmentId: mine.id })).toThrow(/PNG, JPG/);

		// a ref from another source type does not grant the cover; a page_block ref on this page does
		const theirs = await upload(other, 'theirs.png');
		attachments.addRef(other, theirs.id, 'keep_note', p.id);
		expect(() => pages.setCover(me, p.id, { coverAttachmentId: theirs.id })).toThrow(/Not found/);
		attachments.addRef(other, theirs.id, 'page_block', p.id);
		expect(pages.setCover(me, p.id, { coverAttachmentId: theirs.id }).page.coverAttachmentId).toBe(theirs.id);
	});

	it('D-V4-47 a duplicate or template copy keeps the cover only when the copy owner owns the file', async () => {
		// foreign: my cover on a page shared with neina -> her copy has no cover and no ref
		const src = page();
		const mine = await upload();
		pages.setCover(me, src.id, { coverAttachmentId: mine.id });
		shares.put('page', me, src.id, { username: 'neina', permission: 'view' });
		const foreign = duplicate.duplicate(other, src.id);
		expect(foreign.coverAttachmentId).toBeNull();
		expect(ref(foreign.id)).toBeNull();

		// owned: her own page and own file survive the copy
		const ownPage = pages.create(other, pages.createSchema.parse({ title: 'Neina cover' }));
		const theirs = await upload(other, 'theirs.png');
		pages.setCover(other, ownPage.id, { coverAttachmentId: theirs.id });
		const kept = duplicate.duplicate(other, ownPage.id);
		expect(kept.coverAttachmentId).toBe(theirs.id);
		expect(ref(kept.id)).toBeTruthy();
		expect(attachments.readable(other, theirs.id).inline).toBe(true);

		// a page made from that template takes the same rule
		pages.setTemplate(other, ownPage.id, true);
		const fromTpl = duplicate.createFromTemplate(other, ownPage.id, null);
		expect(fromTpl.coverAttachmentId).toBe(theirs.id);
		expect(ref(fromTpl.id)).toBeTruthy();
	});
});
