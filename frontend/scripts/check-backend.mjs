// Pre-step for `npm run test:e2e:api`: fail fast, with a clear message, when the P3 stack isn't running.
// It needs the API gateway on :8080 and the app on :5173: the web container that `lms.ps1 up` starts
// (or `npm run dev`, after `docker compose -f infra/compose/compose.yml stop web`; only one of them can
// have the port, the only origin the gateway's CORS allows). Plain Node (no dependencies), so it works
// the same in PowerShell, cmd and bash. The gateway's actuator is internal (port 8090), so any HTTP
// answer from the public port counts as "up". Override with LMS_GATEWAY_URL / LMS_WEB_URL.
const checks = [
  ['API gateway', process.env.LMS_GATEWAY_URL ?? 'http://localhost:8080/'],
  ['Web app', process.env.LMS_WEB_URL ?? 'http://localhost:5173/'],
];

let down = false;
for (const [name, url] of checks) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    console.log(`${name} is up (${url}, HTTP ${response.status}).`);
  } catch (error) {
    console.error(`${name} is not reachable at ${url} (${error.message}).`);
    down = true;
  }
}
if (down) {
  console.error(
    '\nStart the stack from the repo root first (it includes the web container on 5173):',
  );
  console.error('  .\\scripts\\lms.ps1 up');
  console.error(
    'Wait until `.\\scripts\\lms.ps1 ps` shows every container healthy, then run this again.\n',
  );
  process.exit(1);
}
