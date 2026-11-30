// Card 26 (D-V4-48): the three starter templates are code definitions, never saved pages. Client and server
// share this list so the New page rows and the creator can never drift.
export const STARTER_KINDS = ['watch', 'workout', 'dev'] as const;
export type StarterKind = (typeof STARTER_KINDS)[number];
/** `view` is the one-line description both menus show: the view(s) the starter opens with (DESIGN §2.6 line 108) */
export const STARTERS: { kind: StarterKind; name: string; view: string }[] = [
	{ kind: 'watch', name: 'Watch list', view: 'gallery' },
	{ kind: 'workout', name: 'Workout log', view: 'table + calendar' },
	{ kind: 'dev', name: 'Dev tracker', view: 'board' },
];
