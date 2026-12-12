// Keep unsigned local previews separate from the publishing path. electron-builder
// extracts the trusted publisher for app-update.yml from the signing certificate.
const { build } = require('../package.json')
module.exports = {
  ...build,
  forceCodeSigning: true,
  win: { ...build.win, signExecutable: true, verifyUpdateCodeSignature: true },
}
