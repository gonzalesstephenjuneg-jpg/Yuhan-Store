const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const buildId = process.env.RENDER_GIT_COMMIT || `${Date.now()}`;

fs.writeFileSync(
    path.join(root, 'build-version.js'),
    `globalThis.__APP_BUILD_ID__ = ${JSON.stringify(buildId)};\n`
);
fs.writeFileSync(
    path.join(root, 'build-version.json'),
    `${JSON.stringify({ buildId })}\n`
);

console.log(`Generated app build version: ${buildId}`);
