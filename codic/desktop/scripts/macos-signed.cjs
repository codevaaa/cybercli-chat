// This config runs only inside the protected candidate workflow.
const { build } = require('../package.json')
const team = process.env.CODIC_MAC_TEAM_ID
if (!/^[A-Z0-9]{10}$/.test(team ?? '')) throw new Error('Missing or invalid Apple developer team ID')
module.exports = {
  ...build,
  forceCodeSigning: true,
  mac: {
    ...build.mac, identity: '(' + team + ')', hardenedRuntime: true, notarize: true,
    target: ['dmg'],
    extendInfo: {
      NSMicrophoneUsageDescription: 'Codic uses the microphone when you choose voice input.',
    },
  },
  dmg: { sign: true },
}
