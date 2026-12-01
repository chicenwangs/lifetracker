// Card 26 (D-V4-48): starter templates are code definitions, never saved pages. Client and server share this
// list so the New page rows and the creator can never drift. Owner review (2026-12-01): five general shapes,
// each with a one-line "use it for" — none is named after one hobby.
export const STARTER_KINDS = ['log', 'board', 'collection', 'schedule', 'directory'] as const;
export type StarterKind = (typeof STARTER_KINDS)[number];
/** `view` = the view it opens with; `desc` = what it could be used for (both menus show it) */
export const STARTERS: { kind: StarterKind; name: string; view: string; desc: string }[] = [
	{ kind: 'log', name: 'Log', view: 'table + calendar', desc: 'Dated entries with a number: habits, spending, sessions' },
	{ kind: 'board', name: 'Board', view: 'board', desc: 'Things that move through stages: tasks, applications' },
	{ kind: 'collection', name: 'Collection', view: 'gallery', desc: 'Things you keep and rate: books, films, places' },
	{ kind: 'schedule', name: 'Schedule', view: 'calendar', desc: 'Plans on dates in a month view: trips, events' },
	{ kind: 'directory', name: 'Directory', view: 'table', desc: 'People or places with details: contacts, suppliers' },
]; // prettier-ignore
