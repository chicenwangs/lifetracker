// Phone e2e in four processes (CI time): phone and phone-landscape each run as two Playwright shards, so the two
// projects finish in parallel quarters. The desktop step already built this tree, so `build` is reused unless it
// is missing or a source file is newer. E2E_PREBUILT=1 makes the config run `node build` only, and E2E_DIR is
// dropped so each shard gets a fresh temp DB. Each shard also gets its own cached login (separate DBs: one shared
// cookie jar would make another shard's cookie invalid and pay a form login per test) and its own --output dir.
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

mkdirSync('test-results', { recursive: true });

/** run one shard; its output goes to the console and to test-results/phone-<name>.log for the summary */
const run = (name, args, env, shell = false) =>
	new Promise((resolve) => {
		const log = createWriteStream(`test-results/phone-${name}.log`, { flags: 'w' });
		const child = spawn(process.execPath, args, { env, shell });
		child.stdout.on('data', (d) => {
			process.stdout.write(d);
			log.write(d);
		});
		child.stderr.on('data', (d) => {
			process.stderr.write(d);
			log.write(d);
		});
		child.on('error', (e) => {
			console.error(e);
			log.end();
			resolve(1);
		});
		child.on('exit', (code, signal) => {
			log.end();
			resolve(code ?? (signal ? 1 : 0));
		});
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

/** the Playwright summary line from one shard's log */
const summary = (name) => {
	try {
		const txt = readFileSync(`test-results/phone-${name}.log`, 'utf8');
		const count = (re) => Number(txt.match(re)?.[1] ?? 0);
		return {
			ran: count(/(\d+) tests? using \d+ workers?/),
			passed: count(/(\d+) passed/),
			skipped: count(/(\d+) skipped/),
			failed: count(/(\d+) failed/),
			flaky: count(/(\d+) flaky/),
		};
	} catch {
		return { ran: 0, passed: 0, skipped: 0, failed: 0, flaky: 0 };
	}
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
	const code = await new Promise((resolve) => {
		const child = spawn(win ? 'npm.cmd' : 'npm', ['run', 'build'], { stdio: 'inherit', env: process.env, shell: win }); // prettier-ignore
		child.on('error', (e) => {
			console.error(e);
			resolve(1);
		});
		child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
	});
	if (code !== 0) {
		console.error(`build: exit ${code}`);
		process.exit(code);
	}
} else {
	console.log('build: reused (build/ is newer than src/static/drizzle)');
}

const cli = join('node_modules', '@playwright', 'test', 'cli.js');
const shard = (project, i, name, port) =>
	run(name, [cli, 'test', `--project=${project}`, `--shard=${i}/2`, `--output=test-results/run-${name}`], {
		...env,
		E2E_PORT: port,
		E2E_SESSION: `test-results/phone-session-${name}.json`,
	});
const [p1, p2, l1, l2] = await Promise.all([
	shard('phone', 1, 'phone-1', '4301'),
	shard('phone', 2, 'phone-2', '4311'),
	shard('phone-landscape', 1, 'landscape-1', '4321'),
	shard('phone-landscape', 2, 'landscape-2', '4331'),
]);
for (const [name, code] of [
	['phone-1', p1],
	['phone-2', p2],
	['landscape-1', l1],
	['landscape-2', l2],
]) {
	const s = summary(name);
	console.log(
		`${name}: exit ${code} · ran ${s.ran} · passed ${s.passed} · skipped ${s.skipped} · failed ${s.failed} · flaky ${s.flaky}`,
	);
}
process.exitCode = p1 || p2 || l1 || l2 ? 1 : 0;
