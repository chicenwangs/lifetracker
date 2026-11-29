// Phone e2e in parallel (CI time): one build, then the phone and phone-landscape projects as two
// Playwright processes on their own ports. They share `.svelte-kit` / `build`, so neither may build:
// E2E_PREBUILT=1 makes the config run `node build` only. E2E_DIR is dropped so each gets a fresh temp DB.
// Each project also gets its own cached login (they have separate DBs: one shared cookie jar would make
// the other project's cookie invalid and pay a form login per test).
import { spawn } from 'node:child_process';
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

const env = { ...process.env };
delete env.E2E_DIR; // the config mkdtemps a DB per process: two runs must not share one
env.E2E_PREBUILT = '1';

// npm.cmd needs a shell on Windows (Node refuses to spawn .cmd without one)
const win = process.platform === 'win32';
const build = await run(win ? 'npm.cmd' : 'npm', ['run', 'build'], process.env, win);
if (build !== 0) {
	console.error(`build: exit ${build}`);
	process.exit(build);
}

const cli = join('node_modules', '@playwright', 'test', 'cli.js');
const [phone, landscape] = await Promise.all([
	run(process.execPath, [cli, 'test', '--project=phone'], {
		...env,
		E2E_PORT: '4301',
		E2E_SESSION: 'test-results/phone-session-phone.json',
	}),
	run(process.execPath, [cli, 'test', '--project=phone-landscape'], {
		...env,
		E2E_PORT: '4311',
		E2E_SESSION: 'test-results/phone-session-landscape.json',
	}),
]);
console.log(`phone: exit ${phone}`);
console.log(`phone-landscape: exit ${landscape}`);
process.exitCode = phone || landscape ? 1 : 0;
