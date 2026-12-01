import { execa } from 'execa';

const name = process.argv[2] === '--' ? process.argv[3] : process.argv[2];

if (!name || !/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(name)) {
	console.error('Usage: pnpm db:generate <descriptive_snake_case_name>');
	process.exitCode = 1;
} else {
	await execa('pnpm', ['exec', 'drizzle-kit', 'generate', `--name=${name}`], { stdio: 'inherit' });
}
