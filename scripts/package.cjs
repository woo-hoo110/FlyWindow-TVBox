const { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { Data, Resource, NtExecutable, NtExecutableResource } = require('resedit');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const { version, name, main, description, license, repository } = require('../package.json');
const arch = process.arch;
if (process.platform !== 'win32' || !['x64', 'arm64'].includes(arch)) {
  throw new Error('请在 Windows x64 或 Windows ARM64 上运行打包命令');
}
const runtime = path.dirname(require('electron'));
const folder = 'FlyWindow-TVBox-' + arch;
const output = path.join(root, 'dist', folder);
cpSync(runtime, output, {
  recursive: true,
  filter: source => !['default_app.asar', 'electron.exe'].includes(path.basename(source)),
});
const exe = NtExecutable.from(readFileSync(path.join(runtime, 'electron.exe')), { ignoreCert: true });
const resources = NtExecutableResource.from(exe);
const icon = Data.IconFile.from(readFileSync(path.join(root, 'app', 'icon.ico')));
const [group] = Resource.IconGroupEntry.fromEntries(resources.entries);
Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icon.icons.map(item => item.data));
const [info] = Resource.VersionInfo.fromEntries(resources.entries);
info.setFileVersion(version, 1033);
info.setProductVersion(version, 1033);
info.setStringValues({ lang: 1033, codepage: 1200 }, {
  FileDescription: '飞窗 TVBox',
  ProductName: 'FlyWindow TVBox',
  OriginalFilename: 'FlyWindow-TVBox.exe',
  InternalName: 'FlyWindow-TVBox',
});
info.outputToResourceEntries(resources.entries);
resources.outputResource(exe);
writeFileSync(path.join(output, 'FlyWindow-TVBox.exe'), Buffer.from(exe.generate()));
const target = path.join(output, 'resources', 'app');
mkdirSync(path.join(target, 'app'), { recursive: true });
const appFiles = ['main.cjs', 'preload.cjs', 'app/index.html', 'app/style.css', 'app/bundle.js', 'app/icon.png', 'app/icon.ico'];
for (const file of appFiles) {
  copyFileSync(path.join(root, file), path.join(target, file));
}
writeFileSync(path.join(target, 'package.json'), JSON.stringify({ name, main, version }, null, 2));
copyFileSync(path.join(root, 'README.md'), path.join(output, '使用说明.md'));
mkdirSync(path.join(output, 'docs'), { recursive: true });
copyFileSync(path.join(root, 'docs', 'home.png'), path.join(output, 'docs', 'home.png'));
const licenses = [];
for (const [moduleName, file] of [['hls.js', 'LICENSE'], ['json5', 'LICENSE.md'], ['lucide', 'LICENSE']]) {
  const filename = 'LICENSE-' + moduleName + '.txt';
  copyFileSync(path.join(root, 'node_modules', moduleName, file), path.join(output, filename));
  licenses.push(filename);
}

// The registry package uses npm's Electron runtime instead of bundling a second copy.
const npmDir = path.join(root, 'dist', 'github-package');
mkdirSync(path.join(npmDir, 'app'), { recursive: true });
mkdirSync(path.join(npmDir, 'docs'), { recursive: true });
const files = [...appFiles, 'docs/home.png', 'README.md', 'scripts/launch.cjs', ...licenses];
mkdirSync(path.join(npmDir, 'scripts'), { recursive: true });
for (const file of files) {
  const source = licenses.includes(file) ? output : root;
  copyFileSync(path.join(source, file), path.join(npmDir, file));
}
const manifest = {
  name: '@woo-hoo110/flywindow-tvbox',
  version, description, license, main, repository, files,
  bin: { 'flywindow-tvbox': 'scripts/launch.cjs' },
  os: ['win32'],
  cpu: ['x64', 'arm64'],
  engines: { node: '>=22.12.0' },
  dependencies: { electron: require('electron/package.json').version },
  publishConfig: { registry: 'https://npm.pkg.github.com' },
};
writeFileSync(path.join(npmDir, 'package.json'), JSON.stringify(manifest, null, 2));
const zip = path.join(root, 'dist', folder + '.zip');
execFileSync('tar.exe', ['-a', '-cf', zip, '-C', path.dirname(output), folder], { stdio: 'inherit' });
console.log(zip);
