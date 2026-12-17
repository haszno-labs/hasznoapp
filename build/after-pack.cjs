const fs = require('fs');
const path = require('path');

exports.default = async function (context) {
  if (context.electronPlatformName === 'darwin') {
    const pty = path.join(context.appOutDir, context.packager.appInfo.productFilename + '.app',
      'Contents', 'Resources', 'app.asar.unpacked', 'node_modules', 'node-pty');
    for (const dir of ['build/Release', 'prebuilds/darwin-arm64', 'prebuilds/darwin-x64']) {
      const helper = path.join(pty, dir, 'spawn-helper');
      if (fs.existsSync(helper)) fs.chmodSync(helper, 0o755);
    }
  }
  if (context.electronPlatformName === 'linux') {
    const resourcesDir = path.join(context.appOutDir, 'resources');
    const packageTypeFile = path.join(resourcesDir, 'package-type');
    fs.writeFileSync(packageTypeFile, 'AppImage');
  }
};
