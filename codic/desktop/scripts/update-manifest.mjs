import assert from 'node:assert/strict'
import { load, JSON_SCHEMA } from 'js-yaml'

export function verifyUpdateManifest(manifest, config, { version, filename, sha512, size, publisher }) {
  const info = load(manifest, { schema: JSON_SCHEMA })
  const updater = load(config, { schema: JSON_SCHEMA })
  assert.equal(info.version, version)
  assert.equal(info.path, filename)
  assert.equal(info.sha512, sha512)
  assert.equal(info.files?.length, 1)
  const file = info.files[0]
  assert.equal(file.url, filename)
  assert.equal(file.size, size)
  assert.equal(file.sha512, sha512)
  assert.equal(updater.provider, 'generic')
  assert.equal(updater.url, 'https://cybercli-api.onrender.com/api/v1/downloads/codic/updates')
  if (publisher !== undefined) {
    assert.ok(publisher.trim())
    assert.deepEqual([updater.publisherName].flat(), [publisher.trim()])
  }
}
