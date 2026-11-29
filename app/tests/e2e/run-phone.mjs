// Phone e2e in two processes (CI time): the desktop step already built this tree, so `build` is reused unless it
// is missing or a source file is newer. The phone and phone-landscape projects run as two Playwright processes
// on their own ports: E2E_PREBUILT=1 makes the config run `node build` only, and E2E_DIR is dropped so each gets a
// fresh temp DB. Each project also gets its own cached login (separate DBs: one shared cookie jar would make the
// other project's cookie invalid and pay a form login per test).
import { spawn } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** resolve the real exit code (signal => failure) */
const run = (cmd, args, env, shell = false) =>
	new Promise((resolve) => {
		const child = spawn(cmd, args, { stdio: 'inherit', env, shell });
		child.on('error', (e) => {
			console.error(e);
			resolve(1);
		});
		child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
	});

/** newest mtime under a directory (0 when it does not exist) */
const newest = (dir) => {
	let t = 0;
	for (const e of readdirSync(dir, { withFileTypes: true })) {
		const p = join(dir, e.name);
		t = Math.max(t, e.isDirectory() ? newest(p) : statSync(p).mtimeMs);
	}
	return t;
};

const env = { ...process.env };
delete env.E2E_DIR; // the config mkdtemps a DB per process: the two runs must not share one
env.E2E_PREBUILT = '1';

// npm.cmd needs a shell on Windows (Node refuses to spawn .cmd without one)
const win = process.platform === 'win32';
let built = 0;
try {
	built = newest('build');
} catch {
	// no build/ yet: `built` stays 0 and the build runs below
}
const source = Math.max(newest('src'), newest('static'), newest('drizzle'));
if (!built || source > built) {
	console.log('build: running npm run build (build/ is missing or older than src/static/drizzle)');
	const code = await run(win ? 'npm.cmd' : 'npm', ['run', 'build'], process.env, win);
	if (code !== 0) {
		console.error(`build: exit ${code}`);
		process.exit(code);
	}
} else {
	console.log('build: reused (build/ is newer than src/static/drizzle)');
}

const cli = join('node_modules', '@playwright', 'test', 'cli.js');
const [phone, landscape] = await Promise.all([
	run(process.execPath, [cli, 'test', '--project=phone', '--output=test-results/run-phone'], {
		...env,
		E2E_PORT: '4301',
		E2E_SESSION: 'test-results/phone-session-phone.json',
	}),
	run(process.execPath, [cli, 'test', '--project=phone-landscape', '--output=test-results/run-landscape'], {
		...env,
		E2E_PORT: '4311',
		E2E_SESSION: 'test-results/phone-session-landscape.json',
	}),
]);
console.log(`phone: exit ${phone}`);
console.log(`phone-landscape: exit ${landscape}`);
process.exitCode = phone || landscape ? 1 : 0;
