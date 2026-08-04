import { access, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const files = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '--', '*.md'],
  { encoding: 'utf8' },
)
  .trim()
  .split('\n')
  .filter(Boolean);
const failures: string[] = [];
const markdownLink = /!?\[[^\]]*\]\(([^)]+)\)/g;

for (const file of files) {
  const content = await readFile(file, 'utf8');
  for (const match of content.matchAll(markdownLink)) {
    const target = match[1]?.trim();
    if (!target || /^(https?:|mailto:|#)/.test(target)) continue;
    const [path] = target.split('#');
    if (!path) continue;
    const decoded = decodeURIComponent(path.replace(/^<|>$/g, ''));
    try {
      await access(resolve(dirname(file), decoded));
    } catch {
      failures.push(`${file}: missing ${target}`);
    }
  }
}

if (failures.length > 0) {
  process.stderr.write(`${failures.join('\n')}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Validated local links in ${files.length} Markdown files.\n`);
}
