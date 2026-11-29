// Desktop e2e in two shards (CI time): one build, then two Playwright processes on their own ports, each with
// half the desktop specs. They share `.svelte-kit` / `build`, so neither may build: E2E_PREBUILT=1 makes the
// config run `node build` only. E2E_DIR is dropped so each gets a fresh temp DB.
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
const shard = (filter, port, output) =>
	run(process.execPath, [cli, 'test', filter, '--project=desktop', `--output=${output}`], {
		...env,
		E2E_PORT: port,
	});

// A = flow + cards 01–10 (153 tests), B = cards 11–39 (163 tests). No file is in both, none is left out.
const [a, b] = await Promise.all([
	shard('flow\\.spec\\.ts|v4/0[1-9]-|v4/10-', '4401', 'test-results/run-shard-a'),
	shard('v4/(1[1-9]|2[0-9]|3[0-9])-', '4411', 'test-results/run-shard-b'),
]);
console.log(`shard a: exit ${a}`);
console.log(`shard b: exit ${b}`);
process.exitCode = a || b ? 1 : 0;
