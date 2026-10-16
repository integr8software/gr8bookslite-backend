const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '../..');
const projectionRoot = path.join(projectRoot, '.temp/prisma-legacy');

function legacySchemaFiles(root = projectRoot) {
  function walk(directory) {
    return fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((entry) => {
      const file = path.join(directory, entry.name);
      return entry.isDirectory() ? walk(file) : entry.name.endsWith('.prisma') ? [file] : [];
    });
  }
  return [path.join(root, 'prisma/schema.prisma'), ...walk(path.join(root, 'prisma/models'))];
}

// Prisma recursively loads every .prisma below its directory. Isolate only the
// existing active sources so sibling domain foundations cannot enter that schema.
function prepareLegacySchema(root = projectRoot, destination = projectionRoot) {
  fs.mkdirSync(destination, { recursive: true });
  const files = legacySchemaFiles(root);
  const wanted = new Set(files.map((file) => path.relative(path.join(root, 'prisma'), file)));
  function removeStale(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) removeStale(file);
      else if (entry.name.endsWith('.prisma') && !wanted.has(path.relative(destination, file))) fs.unlinkSync(file);
    }
  }
  removeStale(destination);
  for (const file of files) {
    const target = path.join(destination, path.relative(path.join(root, 'prisma'), file));
    const content = fs.readFileSync(file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (!fs.existsSync(target) || !content.equals(fs.readFileSync(target))) fs.writeFileSync(target, content);
  }
  return destination;
}

function applyLegacyFormatting(root = projectRoot, source = projectionRoot) {
  for (const file of legacySchemaFiles(root)) {
    fs.copyFileSync(path.join(source, path.relative(path.join(root, 'prisma'), file)), file);
  }
}

module.exports = { projectRoot, legacySchemaFiles, prepareLegacySchema, applyLegacyFormatting };
