// Compares each OpenAPI contract with what the running service publishes (docs/FRONTEND.md, §9).
//
//   npm run compare:api      (the stack must be up: .\scripts\lms.ps1 up)
//
// For every service it lists the endpoints (method + path) that are only in the contract, or only
// in the service's live /v3/api-docs (through the gateway), and says when a contract is missing.
// It changes nothing: tell the service's owner. The contract's endpoints are read from the
// generated src/api/types/<service>.ts (run `npm run gen:api` first if a contract changed).
// Exit code 0 even when they differ: it's a report, not a gate (`npm run check:api` is the gate).
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const gateway = process.env.LMS_GATEWAY_URL ?? 'http://localhost:8080';
const frontend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVICES = [
  ['identity-service', 'Albert (M1)'],
  ['course-service', 'Tushar (M2)'],
  ['content-service', 'Orestes (M3)'],
  ['enrolment-assessment-service', 'Dennis (M4)'],
  ['review-service', 'Vera (M5)'],
  ['notification-reporting-service', 'Mike (M6)'],
];
const METHODS = ['get', 'put', 'post', 'delete', 'patch'];

/** `{id}` and `{courseId}` are the same path for this comparison. */
const normalize = (method, route) => `${method.toUpperCase()} ${route.replace(/\{[^}]+\}/g, '{}')}`;

/** Endpoints declared in the generated types' `paths` interface (`get: operations[...]`). */
async function contractEndpoints(service) {
  const text = await readFile(path.join(frontend, 'src/api/types', `${service}.ts`), 'utf8').catch(
    () => null,
  );
  if (text === null) return null;
  const body = text.slice(
    text.indexOf('export interface paths'),
    text.indexOf('export type webhooks'),
  );
  const endpoints = new Set();
  let route = null;
  for (const line of body.split(/\r?\n/)) {
    const pathMatch = /^ {4}"([^"]+)": \{/.exec(line);
    if (pathMatch) route = pathMatch[1];
    const methodMatch = /^ {8}(get|put|post|delete|patch): (?!never)/.exec(line);
    if (route && methodMatch) endpoints.add(normalize(methodMatch[1], route));
  }
  return endpoints;
}

/** Endpoints the running service publishes, or an error message. */
async function liveEndpoints(service) {
  try {
    const response = await fetch(`${gateway}/v3/api-docs/${service}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return `HTTP ${response.status} from ${gateway}/v3/api-docs/${service}`;
    const doc = await response.json();
    const endpoints = new Set();
    for (const [route, item] of Object.entries(doc.paths ?? {})) {
      for (const method of METHODS) if (item[method]) endpoints.add(normalize(method, route));
    }
    return endpoints;
  } catch (error) {
    return `not reachable (${error.message})`;
  }
}

const only = (a, b) => [...a].filter((endpoint) => !b.has(endpoint)).sort();

for (const [service, owner] of SERVICES) {
  const [contract, live] = await Promise.all([contractEndpoints(service), liveEndpoints(service)]);
  console.log(`\n${service} — ${owner}`);
  if (contract === null) console.log(`  contract: MISSING (contracts/openapi/${service}.yaml)`);
  if (typeof live === 'string') {
    console.log(`  running service: ${live}`);
    continue;
  }
  if (contract === null) {
    console.log(`  running service publishes ${live.size} endpoint${live.size === 1 ? '' : 's'}`);
    continue;
  }
  const missingInService = only(contract, live);
  const missingInContract = only(live, contract);
  if (missingInService.length === 0 && missingInContract.length === 0) {
    console.log(`  contract and running service match (${live.size} endpoints)`);
  }
  for (const endpoint of missingInService) console.log(`  only in the contract: ${endpoint}`);
  for (const endpoint of missingInContract) console.log(`  only in the service:  ${endpoint}`);
}
