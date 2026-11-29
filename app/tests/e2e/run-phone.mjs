// Phone e2e in four processes (CI time): the desktop step already built this tree, so `build` is reused
// unless it is missing or a source file is newer. Each process is one project half (`--shard=i/2` keeps whole
// files together), on its own port, temp DB and login cache: E2E_PREBUILT=1 makes the config run `node build`
// only, and E2E_DIR is dropped so every process gets a fresh temp DB.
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
delete env.E2E_DIR; // the config mkdtemps a DB per process: the shards must not share one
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
const procs = [
	{ name: 'phone-1', project: 'phone', shard: 1, port: '4301' },
	{ name: 'phone-2', project: 'phone', shard: 2, port: '4311' },
	{ name: 'landscape-1', project: 'phone-landscape', shard: 1, port: '4321' },
	{ name: 'landscape-2', project: 'phone-landscape', shard: 2, port: '4331' },
];
const codes = await Promise.all(
	procs.map((p) =>
		run(
			process.execPath,
			[cli, 'test', `--project=${p.project}`, `--shard=${p.shard}/2`, `--output=test-results/run-${p.name}`],
			{
				...env,
				E2E_PORT: p.port,
				E2E_SESSION: `test-results/${p.name}-session.json`, // separate DBs: one cookie jar would clash
			},
		),
	),
);
procs.forEach((p, i) => console.log(`${p.name}: exit ${codes[i]}`));
process.exitCode = codes.some(Boolean) ? 1 : 0;
