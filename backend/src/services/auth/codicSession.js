import CodicDevice from '../../models/CodicDevice.js'

// Only inspect a token after Supabase has validated it, or when the token came
// from an authenticated handoff record or directly from the refresh provider.
export function verifiedSessionId(token, userId) {
  try {
    const { sub, session_id: id } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'))
    if (sub === userId && typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) return id.toLowerCase()
  } catch { /* Older clients can use other token formats outside Codic. */ }
  return null
}

export function denyDeviceSession(res) {
  return res.set('Cache-Control', 'no-store').status(401).json({
    error: 'This Codic device session is no longer active. Sign in again.',
    error_code: 'codic_device_revoked',
  })
}

export function isRevokedSession(userId, sessionId) {
  return CodicDevice.exists({
    user_id: userId, session_ids: sessionId,
    $or: [{ revoked_at: { $ne: null } }, { active_session: { $ne: sessionId } }],
  })
}

export async function checkDeviceSession(token, userId, res) {
  const id = verifiedSessionId(token, userId)
  if (!id) return true
  try {
    if (!await isRevokedSession(userId, id)) return true
    denyDeviceSession(res)
  } catch {
    res.status(503).json({ error: 'Session verification is temporarily unavailable.' })
  }
  return false
}

export async function bindDevice(userId, sessionId, device, handoff = false) {
  const { deviceId, platform, appVersion, displayName } = device
  const active = { revoked_at: null, active_session: sessionId }
  // A silent registration may migrate an active legacy row. A new session
  // can replace an existing binding only when redeeming a fresh browser ticket.
  const eligible = handoff
    ? { $or: [active, { session_ids: { $ne: sessionId } }] }
    : { revoked_at: null, active_session: { $in: [null, sessionId] } }
  try {
    return await CodicDevice.findOneAndUpdate(
      { user_id: userId, device_id: deviceId, ...eligible },
      {
        $set: { ...active, platform, app_version: appVersion, display_name: displayName, last_seen_at: new Date() },
        $setOnInsert: { user_id: userId, device_id: deviceId },
        $addToSet: { session_ids: sessionId },
      },
      { returnDocument: 'after', upsert: true, runValidators: true, setDefaultsOnInsert: true },
    ).select('device_id platform app_version display_name created_at last_seen_at revoked_at').lean()
  } catch (error) {
    // The unique indexes also reject re-binding a retired session to a new device ID.
    if (error?.code === 11000) {
      // Two windows may race the initial insert. Accept the winning row only
      // when it is still active for this exact device and session.
      return CodicDevice.findOne({ user_id: userId, device_id: deviceId, ...active })
        .select('device_id platform app_version display_name created_at last_seen_at revoked_at').lean()
    }
    throw error
  }
}
