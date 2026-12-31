// Bubblewrap uses local icons so generation does not depend on an earlier deployment.
const { TwaManifest, TwaGenerator, ConsoleLog } = require('@bubblewrap/core');
const { readFileSync, writeFileSync } = require('node:fs');
const { createServer } = require('node:http');
const path = require('node:path');

(async () => {
  const root = __dirname;
  const manifest = await TwaManifest.fromFile(path.join(root, 'twa-manifest.json'));
  const server = createServer((req, res) => {
    if (req.url === '/manifest.webmanifest') {
      res.setHeader('Content-Type', 'application/manifest+json');
      res.end(readFileSync(path.join(root, '../src/app/manifest.webmanifest')));
      return;
    }
    const name = req.url === '/icon.png' ? 'kosmos-512.png' : 'kosmos-maskable-512.png';
    res.setHeader('Content-Type', 'image/png');
    res.end(readFileSync(path.join(root, '../public/icons', name)));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    manifest.iconUrl = `${origin}/icon.png`;
    manifest.maskableIconUrl = `${origin}/maskable.png`;
    manifest.webManifestUrl = new URL(`${origin}/manifest.webmanifest`);
    await new TwaGenerator().createTwaProject(root, manifest, new ConsoleLog('Kosmos'));
    const gradle = path.join(root, 'app/build.gradle');
    writeFileSync(gradle, readFileSync(gradle, 'utf8').replaceAll(origin, `https://${manifest.host}`));
    // Bubblewrap still emits jcenter; Android dependencies are available on Maven Central.
    const build = path.join(root, 'build.gradle');
    writeFileSync(build, readFileSync(build, 'utf8').replaceAll('jcenter()', 'mavenCentral()'));
  } finally {
    server.closeAllConnections();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
