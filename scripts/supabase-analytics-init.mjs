import { spawnSync } from 'node:child_process';

const projectRef = process.env.SUPABASE_PROJECT_REF?.trim();
const adminToken = process.env.OPENBENTO_ANALYTICS_ADMIN_TOKEN?.trim();

const required = [
  ['SUPABASE_PROJECT_REF', projectRef],
  ['OPENBENTO_ANALYTICS_ADMIN_TOKEN', adminToken],
];

const missing = required.filter(([, v]) => !v).map(([k]) => k);
if (missing.length > 0) {
  console.error(`Missing env vars: ${missing.join(', ')}`);
  console.error('Example:');
  console.error(
    '  SUPABASE_PROJECT_REF=xxxx OPENBENTO_ANALYTICS_ADMIN_TOKEN=... npm run analytics:supabase:init',
  );
  process.exit(1);
}

if (!/^[a-z0-9-]+$/.test(projectRef)) {
  console.error('Invalid project reference.');
  process.exit(1);
}

if (spawnSync('supabase', ['--version'], { stdio: 'ignore' }).status !== 0) {
  console.error('Supabase CLI not found. See https://supabase.com/docs/guides/cli');
  process.exit(1);
}

// Keep credentials out of the shell, command logs and exception text.
const run = (step, args, quiet = false) => {
  console.log(step);
  const result = spawnSync('supabase', args, { stdio: quiet ? 'ignore' : 'inherit' });
  if (result.status !== 0) {
    console.error('Supabase setup stopped during this step.');
    process.exit(result.status ?? 1);
  }
};

run('Linking project', ['link', '--project-ref', projectRef]);
run('Applying schema migrations', ['db', 'push']);
// Hosted Edge Functions already receive SUPABASE_SERVICE_ROLE_KEY from Supabase.
run('Setting the admin token', ['secrets', 'set', `OPENBENTO_ANALYTICS_ADMIN_TOKEN=${adminToken}`], true);
for (const name of ['openbento-analytics-track', 'openbento-analytics-admin']) {
  run(`Deploying ${name}`, ['functions', 'deploy', name, '--use-api', '--no-verify-jwt']);
}

const supabaseUrl = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '') || `https://${projectRef}.supabase.co`;
console.log('\nDone.');
console.log(`Track endpoint: ${supabaseUrl}/functions/v1/openbento-analytics-track`);
console.log(`Admin endpoint: ${supabaseUrl}/functions/v1/openbento-analytics-admin`);
