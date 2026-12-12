import mongoose from 'mongoose'

// Keep shared identity fields separate from billing, login and moderation records.
const schema = new mongoose.Schema({
  _id: { type: String, required: true },
  name: { type: String, required: true, maxlength: 64 },
  username: { type: String, required: true, unique: true, match: /^[a-z0-9_]{3,30}$/ },
  avatar: { type: String, default: '', maxlength: 65536 },
  isPublic: { type: Boolean, default: false },
  revision: { type: Number, required: true, min: 1 },
}, { timestamps: true, versionKey: false })

export default mongoose.model('CodicProfile', schema)
