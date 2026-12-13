import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, channel] = process.argv.slice(2);
const x64Path = join(dir, `${channel}.yml`);
const arm64Path = join(dir, `${channel}-win-arm64.yml`);

function readInstaller(file, arch) {
  const text = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  const version = /^version: (.+)$/m.exec(text)?.[1];
  const entry = /^files:\n(  - url: (.+)\n(?:    .+\n)+)path: (.+)$/m.exec(text);
  if (!version || !entry || entry[2] !== entry[3] || !entry[2].endsWith(`-${version}-win-${arch}.exe`)) {
    throw new Error(`Expected one ${arch} installer in ${file}`);
  }
  return { version, text, files: entry[1] };
}

const x64 = readInstaller(x64Path, 'x64');
const arm64 = readInstaller(arm64Path, 'arm64');
if (x64.version !== arm64.version) throw new Error('Windows installer versions differ');
writeFileSync(x64Path, x64.text.replace(/^path:/m, () => `${arm64.files}path:`));
unlinkSync(arm64Path);
