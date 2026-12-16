import mongoose from 'mongoose'

// Voluntary desktop reports are separate from metering and the credit ledger.
const schema = new mongoose.Schema({
  _id: String,
  user_id: { type:String, required:true },
  provider: { type:String, required:true },
  model: { type:String, required:true },
  inputTokens: Number,
  outputTokens: Number,
  recorded: { type:Date, default:Date.now, expires:90*86400 },
}, {versionKey:false})
schema.index({user_id:1,recorded:-1})
export default mongoose.model('CodicDirectUsage',schema)
