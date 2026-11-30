// Card 26 (D-V4-48, O-3, DESIGN §2.12): one call builds one starter page from a code definition: the page, its
// database block, properties, views and view config in one transaction, so a failure leaves no rows behind.
// The definitions are never pages, so nothing appears in From template, findByTitle or search before a tap.
import { txImmediate } from './db';
import { bad } from './http';
import * as dbs from './repo/databases';
import * as pages from './repo/pages';
import { OPTION_COLORS, type PropType, type ViewConfig } from '$lib/dbvalues';
import type { StarterKind } from '$lib/starters';
import type { PageDTO } from '$lib/types';

/** the same colour tokens the + Options flow gives a new option (dbvalues OPTION_COLORS): starters add no colour */
const options = (labels: string[]) =>
	labels.map((label, i) => ({
		id: `o${i}`,
		label,
		color: OPTION_COLORS[i % OPTION_COLORS.length] as string,
	}));

type Def = {
	name: string;
	/** the title property's name ('Name', the database default, unless the starter names it) */
	title: string;
	props: { name: string; type: PropType; options?: string[] }[];
	view: {
		name: string;
		type: 'gallery' | 'calendar' | 'board';
		config: (id: (name: string) => string) => ViewConfig;
	};
	/** which view opens the page: the default Table, or the added one (the table is removed then) */
	selected: 'table' | 'view';
};

const DEFS: Record<StarterKind, Def> = {
	// card 26 C2 / DESIGN line 150: gallery card = Status + Rating (the first two non-title properties)
	watch: {
		name: 'Watch list',
		title: 'Name',
		props: [
			{ name: 'Status', type: 'select', options: ['Want', 'Watching', 'Done'] },
			{ name: 'Rating', type: 'number' },
			{ name: 'Type', type: 'select', options: ['Film', 'Series', 'Anime', 'Book'] },
		],
		view: { name: 'Gallery', type: 'gallery', config: (id) => ({ cardProps: [id('Status'), id('Rating')] }) },
		selected: 'view',
	},
	// card 26 C3 / DESIGN line 151: table selected, a calendar on Date
	workout: {
		name: 'Workout log',
		title: 'Exercise',
		props: [
			{ name: 'Date', type: 'date' },
			{ name: 'Sets', type: 'number' },
			{ name: 'Reps', type: 'number' },
			{ name: 'Weight kg', type: 'number' },
		],
		view: { name: 'Calendar', type: 'calendar', config: (id) => ({ dateProp: id('Date') }) },
		selected: 'table',
	},
	// card 26 C4 / DESIGN line 152: board selected, grouped by Status
	dev: {
		name: 'Dev tracker',
		title: 'Name',
		props: [
			{ name: 'Status', type: 'select', options: ['Backlog', 'Doing', 'Review', 'Done'] },
			{ name: 'Priority', type: 'select', options: ['Low', 'Med', 'High'] },
			{ name: 'Link', type: 'url' },
		],
		view: { name: 'Board', type: 'board', config: (id) => ({ groupBy: id('Status') }) },
		selected: 'view',
	},
};

/** create one normal page from a starter definition; every row or none (one transaction). `pageIds` lists every
 *  page root the tap created (one today) so Undo can trash them in one batch (D-V4-42). */
export function createStarter(ownerId: string, kind: StarterKind): { page: PageDTO; pageIds: string[] } {
	return txImmediate(() => {
		const def = DEFS[kind];
		if (!def) bad('unknown starter', 'bad_starter');
		// databases.create makes the root page for us and writes the database block into its doc
		const created = dbs.create(ownerId, { pageId: null, title: def.name });
		const fresh = dbs.get(ownerId, created.id);
		const title = fresh.props.find((p) => p.type === 'title');
		if (title && title.name !== def.title) dbs.patchProp(ownerId, title.id, { name: def.title });
		const ids: Record<string, string> = {};
		for (const p of def.props)
			ids[p.name] = dbs.addProp(
				ownerId,
				created.id,
				dbs.propCreateSchema.parse({
					name: p.name,
					type: p.type,
					config: p.options ? { options: options(p.options) } : {},
				}),
			).id;
		const view = dbs.addView(ownerId, created.id, def.view.name, def.view.type);
		dbs.patchView(ownerId, view.id, { config: def.view.config((name) => ids[name] ?? '') });
		// the view that was not asked for must not open the page: the default Table goes when the starter names another
		if (def.selected === 'view') {
			const table = fresh.views.find((v) => v.type === 'table');
			if (table) dbs.deleteView(ownerId, table.id);
		}
		return {
			page: pages.get(ownerId, created.pageId, false),
			pageIds: [created.pageId],
		};
	});
}
