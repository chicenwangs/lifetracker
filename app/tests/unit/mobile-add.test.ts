import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	addSheet,
	clearDraft,
	closeAdd,
	NOTE_DRAFT,
	openAdd,
	persistAddDrafts,
	PLAN_DRAFT,
	restoreAddDrafts,
} from '../../src/lib/client/mobile.svelte';

const store = new Map<string, string>();

beforeEach(() => {
	store.clear();
	vi.stubGlobal('sessionStorage', {
		getItem: (k: string) => store.get(k) ?? null,
		setItem: (k: string, v: string) => store.set(k, v),
		removeItem: (k: string) => store.delete(k),
	});
	closeAdd();
	addSheet.text = '';
	addSheet.prefilled = false;
});

describe('mobile Add sheet drafts (#610)', () => {
	it('pre-filled entry leaves a saved plan draft untouched and does not restore over it', () => {
		// Normal session saves a draft
		openAdd('');
		expect(addSheet.prefilled).toBe(false);
		expect(restoreAddDrafts('')).toBe('');
		addSheet.text = 'Dentist tomorrow 3pm';
		persistAddDrafts(addSheet.text, '');
		expect(store.get(PLAN_DRAFT)).toBe('Dentist tomorrow 3pm');
		closeAdd();

		// Pre-filled entry (e.g. from a free time slot) is one-off
		openAdd('2pm to 3pm ');
		expect(addSheet.prefilled).toBe(true);
		expect(restoreAddDrafts('')).toBe('');
		expect(addSheet.text).toBe('2pm to 3pm ');

		// Typing or clearing during the pre-filled entry does not touch PLAN_DRAFT
		addSheet.text = 'Standup 2pm to 3pm';
		persistAddDrafts(addSheet.text, 'Quick thought');
		expect(store.get(PLAN_DRAFT)).toBe('Dentist tomorrow 3pm');
		expect(store.get(NOTE_DRAFT)).toBe('Quick thought');
		persistAddDrafts('', 'Quick thought');
		expect(store.get(PLAN_DRAFT)).toBe('Dentist tomorrow 3pm');
		closeAdd();

		// Reopening Add normally still restores the saved draft
		openAdd('');
		expect(addSheet.prefilled).toBe(false);
		expect(restoreAddDrafts('')).toBe('Quick thought');
		expect(addSheet.text).toBe('Dentist tomorrow 3pm');

		// Clearing note draft removes it immediately
		clearDraft(NOTE_DRAFT);
		expect(store.get(NOTE_DRAFT)).toBeUndefined();
	});
});
