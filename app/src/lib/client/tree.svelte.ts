// Card 27: a page action can ask the sidebar page tree to reveal a page's children (the Markdown import shows the
// tree it just created). The tree keeps its own open state; this only ever opens nodes, never closes them.
export const treeReveal = $state<{ ids: string[] }>({ ids: [] });

export function revealTree(...ids: string[]): void {
	for (const id of ids) if (id && !treeReveal.ids.includes(id)) treeReveal.ids.push(id);
}
