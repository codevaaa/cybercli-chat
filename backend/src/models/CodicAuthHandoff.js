import mongoose from 'mongoose'

const codicAuthHandoffSchema = new mongoose.Schema({
  user_id: { type: String, required: true, index: true },
  ticket_hash: { type: String, required: true, unique: true, index: true },
  challenge: { type: String, required: true, minlength: 43, maxlength: 43 },
  encrypted_session: { type: String, required: true, maxlength: 32_768 },
  relay_key_hash: { type: String, maxlength: 64 },
  encrypted_ticket: { type: String, maxlength: 256 },
  // Device redemption strips both ciphertexts, leaving only a short-lived receipt.
  redeemed_at: Date,
  device_id: String,
  active_session: String,
  saved_at: Date,
  expires_at: { type: Date, required: true },
}, { timestamps: true, minimize: true })

codicAuthHandoffSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 })
codicAuthHandoffSchema.index({ challenge: 1, relay_key_hash: 1, expires_at: -1 })

export default mongoose.model('CodicAuthHandoff', codicAuthHandoffSchema)
