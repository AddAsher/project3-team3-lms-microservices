// Pre-step for `npm run test:e2e:api`: fail fast, with a clear message, when the P3 stack (the API
// gateway on :8080) isn't running. Plain Node (no dependencies), so it works the same in PowerShell,
// cmd and bash. The gateway's actuator is internal (port 8090), so any HTTP answer from the public
// port counts as "up". Override the URL with LMS_GATEWAY_URL if the gateway runs elsewhere.
const url = process.env.LMS_GATEWAY_URL ?? 'http://localhost:8080/';

try {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  console.log(`API gateway is up (${url}, HTTP ${response.status}).`);
} catch (error) {
  console.error(`\nThe API gateway is not reachable at ${url} (${error.message}).`);
  console.error('Start the stack from the repo root first, then run this command again:');
  console.error('  .\\scripts\\lms.ps1 up');
  console.error('Wait until `.\\scripts\\lms.ps1 ps` shows every service healthy.\n');
  process.exit(1);
}
