import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceRoot = path.join(root, 'src');
const mailerPath = path.join(sourceRoot, 'lib', 'mailer.ts');
const templatePath = path.join(sourceRoot, 'lib', 'email-template.ts');
const files = [];

async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) await collect(target);
    else if (/\.(?:ts|tsx|js|jsx)$/.test(entry.name)) files.push(target);
  }
}

await collect(sourceRoot);
const issues = [];
for (const file of files) {
  const source = await readFile(file, 'utf8');
  if (file !== mailerPath && /\bnodemailer\b|\.sendMail\s*\(/.test(source)) {
    issues.push(`${path.relative(root, file)}: use src/lib/mailer.ts for email delivery`);
  }
  if (file !== mailerPath && file !== templatePath && /renderOfficialEmailTemplate|<!doctype\s+html|<table\s+role=["']presentation/i.test(source)) {
    issues.push(`${path.relative(root, file)}: use the centralized HotNumber email template`);
  }
}

const mailer = await readFile(mailerPath, 'utf8');
if (!mailer.includes('renderOfficialEmailTemplate')) issues.push('src/lib/mailer.ts must render the official template');
if (!mailer.includes('sendAccountVerificationEmail') || !mailer.includes('sendPasswordResetEmail')) {
  issues.push('Existing account and password emails must remain in the central mailer');
}

if (issues.length) {
  process.stderr.write(`Email architecture check failed:\n- ${issues.join('\n- ')}\n`);
  process.exit(1);
}

process.stdout.write(`Email architecture check passed (${files.length} source files; centralized SMTP and template).\n`);
