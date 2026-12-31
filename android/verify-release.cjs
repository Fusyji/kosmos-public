const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const apk = process.argv[2];
assert(apk, 'Pass the signed APK path');
const config = require('./twa-manifest.json');
const tools = path.join(process.env.ANDROID_HOME, 'build-tools/35.0.0');
const certificate = execFileSync(path.join(tools, 'apksigner'), ['verify', '--print-certs', apk], { encoding: 'utf8' });
const fingerprint = certificate.match(/certificate SHA-256 digest: ([a-f\d]+)/i)?.[1].toUpperCase();
assert(fingerprint, 'Missing APK signing certificate');
const links = JSON.parse(readFileSync(path.join(__dirname, '../public/.well-known/assetlinks.json'), 'utf8'));
assert(links.some(link => link.target.package_name === config.packageId &&
  link.relation.includes('delegate_permission/common.handle_all_urls') &&
  link.target.sha256_cert_fingerprints.some(value => value.replaceAll(':', '') === fingerprint)),
'APK certificate and assetlinks.json must match');
const badging = execFileSync(path.join(tools, 'aapt'), ['dump', 'badging', apk], { encoding: 'utf8' });
assert(badging.includes(`package: name='${config.packageId}'`));
assert(badging.includes(`versionCode='${config.appVersionCode}'`));
assert(badging.includes(`versionName='${config.appVersion}'`));
assert(badging.includes(`sdkVersion:'${config.minSdkVersion}'`));
const manifest = execFileSync(path.join(tools, 'aapt'), ['dump', 'xmltree', apk, 'AndroidManifest.xml'], { encoding: 'utf8' });
const resources = execFileSync(path.join(tools, 'aapt'), ['dump', 'strings', apk], { encoding: 'utf8' });
assert(resources.includes(`https://${config.host}/`));
assert(!manifest.includes('android.permission.READ_EXTERNAL_STORAGE'));
console.log(`Verified ${config.packageId} ${config.appVersion}; Android API ${config.minSdkVersion}+; certificate matches assetlinks.json`);
