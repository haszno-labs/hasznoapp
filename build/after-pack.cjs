const fs = require('fs');
const path = require('path');

exports.default = async function (context) {
  if (context.electronPlatformName === 'linux') {
    const resourcesDir = path.join(context.appOutDir, 'resources');
    const packageTypeFile = path.join(resourcesDir, 'package-type');
    fs.writeFileSync(packageTypeFile, 'AppImage');
  }
};
