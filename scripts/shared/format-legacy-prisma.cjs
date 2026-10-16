const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { projectRoot, applyLegacyFormatting } = require('./legacy-prisma-schema.cjs');

const result = spawnSync(process.execPath, [path.join(__dirname, 'run-with-env.cjs'), '.env', 'prisma', 'format'], {
  cwd: projectRoot,
  stdio: 'inherit',
});
if (result.error || result.status !== 0) {
  console.error('Legacy schema formatting failed; source schema files were not updated.');
  process.exitCode = result.status || 1;
} else {
  applyLegacyFormatting();
}
