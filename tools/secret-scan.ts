import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  encoding: 'utf8',
})
  .trim()
  .split('\n')
  .filter(Boolean)
  .filter((file) => !/\.(png|jpg|jpeg|gif|pdf|zip|lock)$/i.test(file));

const patterns: Array<[string, RegExp]> = [
  ['GitHub token', /gh[opsu]_[A-Za-z0-9]{30,}/],
  ['Azure client secret assignment', /AZURE_CLIENT_SECRET[ \t]*=[ \t]*[^\s#=<][^\r\n]*/],
  ['Private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['JWT bearer token', /Bearer\s+eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/],
  ['PostgreSQL credential URL', /postgres(?:ql)?:\/\/[^\s:@]+:[^\s@]+@/],
];
const findings: string[] = [];

for (const file of files) {
  let content: string;
  try {
    content = await readFile(file, 'utf8');
  } catch {
    continue;
  }
  for (const [label, pattern] of patterns) {
    if (pattern.test(content)) findings.push(`${file}: ${label}`);
  }
}

if (findings.length > 0) {
  process.stderr.write(`Potential secrets detected:\n${findings.join('\n')}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Secret scan passed for ${files.length} text files.\n`);
}
