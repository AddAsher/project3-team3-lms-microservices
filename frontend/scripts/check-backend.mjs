// Pre-step for `npm run test:e2e:api`: fail fast, with a clear message, when the Spring Boot
// backend isn't running. Plain Node (no dependencies), so it works the same in PowerShell, cmd and
// bash. Override the URL with LMS_BACKEND_HEALTH_URL if the backend runs elsewhere.
const url = process.env.LMS_BACKEND_HEALTH_URL ?? 'http://localhost:8080/actuator/health';

try {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.status !== 'UP') {
    throw new Error(`HTTP ${response.status}, status ${body.status ?? 'unknown'}`);
  }
  console.log(`Backend is up (${url}).`);
} catch (error) {
  console.error(`\nThe backend is not reachable at ${url} (${error.message}).`);
  console.error('Start it first, then run this command again:');
  console.error('  cd backend');
  console.error('  .\\mvnw.cmd spring-boot:run     (or STS: Run As > Spring Boot App)');
  console.error('Wait for "Started LmsApplication", then: npm run test:e2e:api\n');
  process.exit(1);
}
