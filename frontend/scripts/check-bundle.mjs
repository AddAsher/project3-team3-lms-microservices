// The bundle check (docs/FRONTEND.md, §6): the production build must not contain demo credentials, mock
// sessions or key material. Run after `npm run build`; CI runs it in the frontend job.
//
//   npm run check:bundle            checks dist/
//   node scripts/check-bundle.mjs <folder>
//
// The identity mock (seed users with Password123!, mock tokens) must be tree-shaken out of a build with
// VITE_MOCK_IDENTITY off (the default). Exits with 1 and names the file when a forbidden string is found.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const frontend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.resolve(frontend, process.argv[2] ?? 'dist');

const FORBIDDEN = [
  ['Password123!', 'the seed users’ demo password'],
  ['@lms.test', 'a seed user’s email (identity mock data)'],
  ['mock-refresh.', 'a mock refresh token (identity mock)'],
  ['issueMockSession', 'the identity mock’s session code'],
  ['PRIVATE KEY-----', 'key material'],
];

async function files(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? files(full) : [full];
    }),
  );
  return nested.flat();
}

let all;
try {
  all = (await files(dist)).filter((file) => /\.(js|css|html|map|json|txt)$/.test(file));
} catch {
  console.error(`No build in ${dist}: run "npm run build" first.`);
  process.exit(1);
}
if (all.length === 0) {
  console.error(`No build output in ${dist}: run "npm run build" first.`);
  process.exit(1);
}

let problems = 0;
for (const file of all) {
  const text = await readFile(file, 'utf8');
  for (const [needle, what] of FORBIDDEN) {
    if (text.includes(needle)) {
      problems++;
      console.error(`${path.relative(frontend, file)} contains "${needle}" (${what})`);
    }
  }
}
if (problems > 0) {
  console.error(
    `Bundle check FAILED: ${problems} finding(s). Mock data must only be imported when its switch is on.`,
  );
  process.exit(1);
}
console.log(
  `Bundle check OK: ${all.length} files in ${path.relative(frontend, dist) || '.'}, none of ${FORBIDDEN.length} forbidden strings.`,
);
