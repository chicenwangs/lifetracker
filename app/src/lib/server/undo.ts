// Global undo journal (FEATURES §3 Undo, DESIGN §11). Per user, newest first, 12 h, no redo.
// One UI action = one entry = whole rows before + after. (updated_at alone has 1 s resolution: two quick
// edits would look the same.)
// Undo checks every row still looks exactly as the action left it ("can't undo safely" otherwise),
// then writes the before-rows back in one transaction.
import { handle } from './db';
import { ApiFail } from './http';
import { need, needDb, needRecord } from './repo/shares';
import { newId } from './crypto';
import * as fts from './search';
import { reindex as reindexPage } from './repo/pages';
import { reindex as reindexKeep } from './repo/keep';
import { isoPlus, nowUtcIso } from '$lib/time';

/** tables the journal may touch. Never sessions, users, grants, share codes. Append-only. Restore runs in this
 *  order (pages before database_records before database_values; reminders after their item); undo-delete runs reversed. */
const TABLES = [
	'items',
	'blocks',
	'item_types',
	'pages',
	'database_records',
	'database_values',
	'reminders',
	'attachment_refs',
	'keep_notes',
] as const;
export type Table = (typeof TABLES)[number];
export interface Target {
	t: Table;
	id: string;
	/** optional subset of columns to compare and restore (e.g. ['title'] for a page rename) */
	cols?: string[];
}
type Row = Record<string, unknown>;
interface Snap extends Target {
	before: Row | null;
	/** the row right after the action; null = it did not exist */
	after: Row | null;
	/** #575: optional edit-session key so repeated saves in one focus session coalesce into one undo entry */
	key?: string;
}
export interface UndoRef {
	id: string;
	label: string;
}

const EXPIRES_MS = 12 * 3_600_000;
const db = () => handle().sqlite;
const dbValKey = (id: string) => {
	const i = id.indexOf(':');
	return [id.slice(0, i), id.slice(i + 1)] as const;
};
const get = (t: Table, id: string) => {
	if (t === 'database_values') {
		const [rid, pid] = dbValKey(id);
		return db()
			.prepare(`SELECT * FROM database_values WHERE record_id = ? AND property_id = ?`)
			.get(rid, pid) as Row | undefined;
	}
	return db().prepare(`SELECT * FROM ${t} WHERE id = ?`).get(id) as Row | undefined;
};
const delRow = (t: Table, id: string) => {
	if (t === 'database_values') {
		const [rid, pid] = dbValKey(id);
		db().prepare(`DELETE FROM database_values WHERE record_id = ? AND property_id = ?`).run(rid, pid);
		return;
	}
	db().prepare(`DELETE FROM ${t} WHERE id = ?`).run(id);
};

/**
 * Run `fn` and journal what it changed. `targets` = rows that exist before (they are captured first);
 * `fn` returns its result plus any rows it created. All in one transaction.
 */
export function undoable<T>(
	userId: string,
	label: string,
	targets: Target[],
	fn: () => { result: T; created?: Target[] },
	opts?: { coalesceKey?: string },
): { result: T; undo: UndoRef } {
	return db().transaction(() => {
		const now = nowUtcIso();
		const key = opts?.coalesceKey;
		if (key) {
			const prev = db()
				.prepare(
					`SELECT id, label, rows FROM undo_actions WHERE user_id = ? AND undone_at IS NULL AND expires_at > ?
					 ORDER BY created_at DESC, rowid DESC LIMIT 1`,
				)
				.get(userId, now) as { id: string; label: string; rows: string } | undefined;
			if (prev) {
				const prevRows = JSON.parse(prev.rows) as Snap[];
				const same =
					prevRows.length === targets.length &&
					prevRows.every(
						(s, i) =>
							s.key === key &&
							s.t === targets[i]?.t &&
							s.id === targets[i]?.id &&
							JSON.stringify(s.cols ?? null) === JSON.stringify(targets[i]?.cols ?? null),
					);
				if (same) {
					const { result } = fn();
					const updated: Snap[] = prevRows.map((s) => ({ ...s, after: get(s.t, s.id) ?? null }));
					const noop = updated.every(
						(s) => comparable(s.t, s.before, s.cols) === comparable(s.t, s.after, s.cols),
					);
					if (noop) {
						db().prepare(`UPDATE undo_actions SET undone_at = ? WHERE id = ?`).run(now, prev.id);
					} else {
						db()
							.prepare(`UPDATE undo_actions SET rows = ?, created_at = ?, expires_at = ? WHERE id = ?`)
							.run(JSON.stringify(updated), now, isoPlus(now, EXPIRES_MS), prev.id);
					}
					return { result, undo: { id: prev.id, label: prev.label } };
				}
			}
		}
		const before = new Map(targets.map((x) => [`${x.t}:${x.id}`, { ...x, before: get(x.t, x.id) ?? null }]));
		const { result, created = [] } = fn();
		for (const x of created) if (!before.has(`${x.t}:${x.id}`)) before.set(`${x.t}:${x.id}`, { ...x, before: null });
		const rows: Snap[] = [...before.values()].map((s) => ({
			...s,
			after: get(s.t, s.id) ?? null,
			...(key ? { key } : {}),
		}));
		const id = newId('und');
		db()
			.prepare(`INSERT INTO undo_actions (id, user_id, label, rows, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)`)
			.run(id, userId, label, JSON.stringify(rows), now, isoPlus(now, EXPIRES_MS));
		return { result, undo: { id, label } };
	})();
} // prettier-ignore

/** D-V4-22: two `pages` columns must not be written back by an undo. `revision` would 409 the next
 *  editor save (the editor holds the newer one), and `last_opened_at` is read-state: restoring an old
 *  value would move the page backwards in Recents. Everything else is restored. */
function withoutVolatile(row: Row): Row {
	const out = { ...row };
	delete out.revision;
	delete out.last_opened_at;
	return out;
}

/** the "can't undo safely" shape: opening a page moves `last_opened_at` (the client re-reads itself after
 *  every save), which is not an edit — any other column changing still blocks the undo. */
function comparable(t: Table, row: Row | null, cols?: string[]): string {
	if (row && cols?.length) return JSON.stringify(Object.fromEntries(cols.map((c) => [c, row[c]])));
	if (row && t === 'pages') {
		const out = { ...row };
		delete out.last_opened_at;
		return JSON.stringify(out);
	}
	return JSON.stringify(row);
}

/** card 11: a row restored to live must not fight the partial ics_uid index with a re-imported twin */
function withoutIcsUid(row: Row, id: string): Row {
	if (row.ics_uid == null || row.deleted_at != null) return row;
	const twin = db()
		.prepare(`SELECT 1 FROM items WHERE calendar_id = ? AND ics_uid = ? AND deleted_at IS NULL AND id <> ?`)
		.get(row.calendar_id, row.ics_uid, id);
	return twin ? { ...row, ics_uid: null } : row;
}

/** undo the newest live action of this user (or a given one). Returns its label. */
export function undo(userId: string, id?: string): { label: string } {
	// #571 review: an entry the restore cannot replay is retired after the rollback, or it blocks Ctrl+Z forever
	let stuck: string | undefined;
	try {
		return db().transaction(() => {
			const now = nowUtcIso();
			const a = db()
				.prepare(
					`SELECT id, label, rows FROM undo_actions WHERE user_id = ? AND undone_at IS NULL AND expires_at > ?
					 ${id ? 'AND id = ?' : ''} ORDER BY created_at DESC, rowid DESC LIMIT 1`,
				)
				.get(...(id ? [userId, now, id] : [userId, now])) as { id: string; label: string; rows: string } | undefined;
			if (!a) throw new ApiFail(404, 'nothing_to_undo', 'Nothing to undo.');
			const rows = JSON.parse(a.rows) as Snap[];
			for (const r of rows) {
				const cur = get(r.t, r.id);
				const ref = cur ?? r.before;
				try {
					if (r.t === 'pages' && ref?.owner_id !== userId) {
						need('page', userId, r.id, 'edit');
					} else if (r.t === 'reminders' && ref?.owner_id !== userId) {
						if (ref?.source_type === 'page_todo' && typeof ref.source_id === 'string')
							need('page', userId, ref.source_id, 'edit');
						else throw new ApiFail(404, 'not_found', 'Not found');
					} else if (r.t === 'attachment_refs' && ref?.owner_id !== userId) {
						if ((ref?.ref_type === 'page_cover' || ref?.ref_type === 'page_block') && typeof ref.ref_id === 'string')
							need('page', userId, ref.ref_id, 'edit');
						else throw new ApiFail(404, 'not_found', 'Not found');
					} else if (r.t === 'database_records') {
						if (typeof ref?.database_id === 'string') needDb(userId, ref.database_id, 'edit');
						else throw new ApiFail(404, 'not_found', 'Not found');
					} else if (r.t === 'database_values') {
						const recRow = rows.find((x) => x.t === 'database_records' && x.id === ref?.record_id);
						const dbId =
							(recRow?.before?.database_id as string | undefined) ??
							(recRow?.after?.database_id as string | undefined);
						if (dbId) needDb(userId, dbId, 'edit');
						else if (typeof ref?.record_id === 'string') needRecord(userId, ref.record_id, 'edit');
						else throw new ApiFail(404, 'not_found', 'Not found');
					}
				} catch (e) {
					stuck = a.id;
					throw e;
				}
				if (comparable(r.t, cur ?? null, r.cols) !== comparable(r.t, r.after, r.cols)) {
					// retire refused entry so earlier undo entries remain reachable
					stuck = a.id;
					throw new ApiFail(409, 'cant_undo', `Can't undo safely: "${a.label}" was changed since.`);
				}
			}
			// parents before children on re-insert (a step needs its item), children first on delete
			const order = (t: Table) => TABLES.indexOf(t);
			try {
				for (const r of [...rows].sort((x, y) => order(x.t) - order(y.t) || Number(!!y.before?.parent_id) - Number(!!x.before?.parent_id)).reverse())
					if (!r.before) delRow(r.t, r.id);
				for (const r of [...rows].sort((x, y) => (x.t === y.t ? Number(!!x.before?.parent_id) - Number(!!y.before?.parent_id) : order(x.t) - order(y.t)))) {
					if (!r.before) continue;
					const values =
						r.t === 'items'
							? withoutIcsUid(r.before, r.id)
							: r.t === 'pages'
								? withoutVolatile(r.before)
								: r.before;
					if (get(r.t, r.id)) {
						// UPDATE, never INSERT OR REPLACE: REPLACE deletes the row first and fires ON DELETE SET NULL on children
						if (r.t === 'database_values') {
							db()
								.prepare(
									`UPDATE database_values SET value_json = @value_json, updated_at = @updated_at WHERE record_id = @record_id AND property_id = @property_id`,
								)
								.run(values);
						} else {
							const cols = r.cols?.length ? r.cols : Object.keys(values).filter((c) => c !== 'id');
							db().prepare(`UPDATE ${r.t} SET ${cols.map((c) => `"${c}" = @${c}`).join(', ')} WHERE id = @id`).run(values);
						}
					} else {
						const all = Object.keys(values);
						db().prepare(`INSERT INTO ${r.t} (${all.map((c) => `"${c}"`).join(', ')}) VALUES (${all.map((c) => `@${c}`).join(', ')})`).run(values);
					}
				}
				// #542 #575: keep FTS search index aligned after restoring or removing pages and Keep notes
				for (const r of rows) {
					if (r.t === 'pages') {
						if (!r.before) fts.unindex('page', r.id);
						else reindexPage(String(r.before.owner_id), r.id);
					} else if (r.t === 'keep_notes') {
						if (!r.before) fts.unindex('note', r.id);
						else reindexKeep(String(r.before.owner_id), r.id);
					}
				}
			} catch (e) {
				// #571: a unique key taken since (a type re-made with the old slug) = a clean refusal, not a 500
				if ((e as { code?: string })?.code?.startsWith('SQLITE_CONSTRAINT')) {
					stuck = a.id;
					throw new ApiFail(409, 'cant_undo', `Can't undo: "${a.label}" conflicts with something added since.`);
				}
				throw e;
			}
			db().prepare(`UPDATE undo_actions SET undone_at = ? WHERE id = ?`).run(now, a.id);
			return { label: a.label };
		})();
	} catch (e) {
		// outside the rolled-back transaction: the refused entry is gone so the next Ctrl+Z reaches older ones
		if (stuck) db().prepare(`UPDATE undo_actions SET undone_at = ? WHERE id = ?`).run(nowUtcIso(), stuck);
		throw e;
	}
} // prettier-ignore

export function purgeExpired(now: number = Date.now()): void {
	db().prepare(`DELETE FROM undo_actions WHERE expires_at < ?`).run(nowUtcIso(now));
}

/** on sign-out-everywhere (DESIGN §5) */
export const clearFor = (userId: string) =>
	db().prepare(`DELETE FROM undo_actions WHERE user_id = ?`).run(userId);

/** retire one live undo entry when a caller reversed it via its own direct PATCH (e.g. Keep Restore toast Undo) */
export const retire = (userId: string, id: string) =>
	db()
		.prepare(`UPDATE undo_actions SET undone_at = ? WHERE id = ? AND user_id = ? AND undone_at IS NULL`)
		.run(nowUtcIso(), id, userId);
