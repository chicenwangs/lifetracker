// One toast at a time (FR-H6 undo 5 s). Errors and in-app reminders use the same slot.
export interface ToastAction {
	label: string;
	run: () => void | Promise<void>;
}
export interface Toast {
	id: number;
	text: string;
	kind: 'info' | 'error';
	undo?: () => void | Promise<void>;
	actions?: ToastAction[];
	onclick?: () => void | Promise<void>;
	ms: number;
}

let seq = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let left = 0;
let startedAt = 0;

export const toast = $state<{ current: Toast | null; paused: boolean }>({ current: null, paused: false });

function arm(t: Toast, ms: number) {
	if (timer) clearTimeout(timer);
	left = ms;
	startedAt = Date.now();
	timer = setTimeout(() => {
		if (toast.current?.id === t.id) toast.current = null;
	}, ms);
}

// hover, focus or hidden tab: stop the clock; resume with what is left (min 1.5 s so Undo stays reachable)
export function pauseToast() {
	if (!toast.current || toast.paused) return;
	if (timer) clearTimeout(timer);
	timer = null;
	left = Math.max(1500, left - (Date.now() - startedAt));
	toast.paused = true;
}
export function resumeToast() {
	if (!toast.paused) return;
	toast.paused = false;
	if (toast.current) arm(toast.current, left);
}

export function showToast(
	text: string,
	opts: {
		undo?: Toast['undo'];
		actions?: ToastAction[];
		onclick?: Toast['onclick'];
		kind?: Toast['kind'];
		ms?: number;
	} = {},
) {
	const t: Toast = {
		id: ++seq,
		text,
		kind: opts.kind ?? 'info',
		undo: opts.undo,
		actions: opts.actions,
		onclick: opts.onclick,
		ms: opts.ms ?? 5000,
	};
	toast.paused = false;
	toast.current = t;
	arm(t, t.ms);
}

export function showError(e: unknown) {
	showToast(e instanceof Error ? e.message : 'Something went wrong', { kind: 'error', ms: 8000 });
}

export function closeToast() {
	if (timer) clearTimeout(timer);
	timer = null;
	toast.paused = false;
	toast.current = null;
}
