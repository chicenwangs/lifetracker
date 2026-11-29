// Sigma draws nodes on a WebGL canvas, so a spec cannot query them: screenshot the canvas and decode the round ink
// dots (the same technique the blind suites use). Light theme only: the dark filter matches the light `--ink`.
import type { Locator, Page } from '@playwright/test';
import { inflateSync } from 'node:zlib';

/** decode a Chromium screenshot PNG (8-bit, colour type 2 or 6, no interlace) to one buffer of rows */
export function decodePng(png: Buffer): { w: number; h: number; bpp: number; data: Buffer } {
	let p = 8;
	let w = 0;
	let h = 0;
	let colorType = 0;
	const idat: Buffer[] = [];
	while (p < png.length) {
		const len = png.readUInt32BE(p);
		const type = png.toString('ascii', p + 4, p + 8);
		const data = png.subarray(p + 8, p + 8 + len);
		if (type === 'IHDR') {
			w = data.readUInt32BE(0);
			h = data.readUInt32BE(4);
			colorType = data[9] as number;
		} else if (type === 'IDAT') idat.push(data);
		p += 12 + len;
	}
	const bpp = colorType === 6 ? 4 : 3;
	const raw = inflateSync(Buffer.concat(idat));
	const stride = w * bpp;
	const out = Buffer.alloc(h * stride);
	for (let y = 0; y < h; y++) {
		const f = raw[y * (stride + 1)] as number;
		const src = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
		const dst = out.subarray(y * stride, (y + 1) * stride);
		for (let i = 0; i < stride; i++) {
			const a = i >= bpp ? (dst[i - bpp] as number) : 0;
			const b = y > 0 ? (out[(y - 1) * stride + i] as number) : 0;
			const c = i >= bpp && y > 0 ? (out[(y - 1) * stride + i - bpp] as number) : 0;
			let v = src[i] as number;
			if (f === 1) v += a;
			else if (f === 2) v += b;
			else if (f === 3) v += (a + b) >> 1;
			else if (f === 4) {
				const pp = a + b - c;
				const pa = Math.abs(pp - a);
				const pb = Math.abs(pp - b);
				const pc = Math.abs(pp - c);
				v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
			}
			dst[i] = v & 255;
		}
	}
	return { w, h, bpp, data: out };
}

/** the round ink dots sigma draws for nodes (labels are text, the link edges are red and never counted) */
export function nodeDots(png: Buffer): { x: number; y: number }[] {
	const { w, h, bpp, data } = decodePng(png);
	const dark = (i: number) => {
		const at = i * bpp;
		return (data[at] as number) < 130 && (data[at + 1] as number) < 130 && (data[at + 2] as number) > 30;
	};
	const seen = new Uint8Array(w * h);
	const comps: { x: number; y: number; area: number; bw: number; bh: number }[] = [];
	for (let i = 0; i < w * h; i++) {
		if (!dark(i) || seen[i]) continue;
		const stack = [i];
		seen[i] = 1;
		let area = 0;
		let sx = 0;
		let sy = 0;
		let minX = w;
		let maxX = 0;
		let minY = h;
		let maxY = 0;
		while (stack.length) {
			const j = stack.pop() as number;
			const x = j % w;
			const y = (j - x) / w;
			area++;
			sx += x;
			sy += y;
			minX = Math.min(minX, x);
			maxX = Math.max(maxX, x);
			minY = Math.min(minY, y);
			maxY = Math.max(maxY, y);
			for (let dy = -1; dy <= 1; dy++)
				for (let dx = -1; dx <= 1; dx++) {
					const nx = x + dx;
					const ny = y + dy;
					if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
					const k = ny * w + nx;
					if (dark(k) && !seen[k]) {
						seen[k] = 1;
						stack.push(k);
					}
				}
		}
		const bw = maxX - minX + 1;
		const bh = maxY - minY + 1;
		// a node dot is round and filled; glyphs are thin and words are long
		if (area >= 40 && bw >= 7 && bh >= 7 && bw / bh > 0.6 && bw / bh < 1.6)
			comps.push({ x: sx / area, y: sy / area, area, bw, bh });
	}
	// biggest first: this page (16 px), then the 1-hop ring (9 px), then the 2-hop one (5 px)
	return comps.sort((a, b) => b.area - a.area).map((c) => ({ x: c.x, y: c.y }));
}

/** node positions in page pixels: the canvas is screenshotted after the layout worker settles, then decoded */
export async function nodePoints(page: Page, canvas: Locator, settle = 2000) {
	const b = await canvas.boundingBox();
	if (!b) throw new Error('graph canvas missing');
	await page.waitForTimeout(settle); // the layout worker stops after ~1.5 s; positions settle
	const shot = await page.screenshot({ clip: b, scale: 'css' });
	return nodeDots(shot).map((d) => ({ x: b.x + d.x, y: b.y + d.y }));
}
