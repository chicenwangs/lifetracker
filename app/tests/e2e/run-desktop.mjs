// Desktop e2e in four shards (CI time): one build, then four Playwright processes on their own ports, each
// running a quarter of the desktop files. `--shard=i/4` keeps whole files together, so per-file order and the
// serial groups inside a file are the same as a single run. They share `.svelte-kit` / `build`, so none may
// build: E2E_PREBUILT=1 makes the config run `node build` only. E2E_DIR is dropped so each gets a fresh temp DB.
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
delete env.E2E_DIR; // the config mkdtemps a DB per process: the shards must not share one
env.E2E_PREBUILT = '1';

// npm.cmd needs a shell on Windows (Node refuses to spawn .cmd without one)
const win = process.platform === 'win32';
const build = await run(win ? 'npm.cmd' : 'npm', ['run', 'build'], process.env, win);
if (build !== 0) {
	console.error(`build: exit ${build}`);
	process.exit(build);
}

const cli = join('node_modules', '@playwright', 'test', 'cli.js');
const shard = (i, port) =>
	run(
		process.execPath,
		[cli, 'test', '--project=desktop', `--shard=${i}/4`, `--output=test-results/run-desktop-${i}`],
		{ ...env, E2E_PORT: port },
	);

const [a, b, c, d] = await Promise.all([
	shard(1, '4401'),
	shard(2, '4411'),
	shard(3, '4421'),
	shard(4, '4431'),
]);
console.log(`shard 1: exit ${a}`);
console.log(`shard 2: exit ${b}`);
console.log(`shard 3: exit ${c}`);
console.log(`shard 4: exit ${d}`);
process.exitCode = a || b || c || d ? 1 : 0;
