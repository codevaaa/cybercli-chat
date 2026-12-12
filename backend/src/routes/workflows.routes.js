import { z } from 'zod'
import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import Workflow from '../models/Workflow.js'

const router = Router()

// Get all workflows for logged in user
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const workflows = await Workflow.find({ user_id: req.user.id }).sort({ updatedAt: -1 })
    const formatted = workflows.map(w => ({
      id: w._id,
      _id: w._id,
      name: w.name,
      description: w.description,
      prompt: w.prompt,
      model: w.model,
      updatedAt: w.updatedAt
    }))
    res.json({ success: true, workflows: formatted })
  } catch (err) {
    next(err)
  }
})

const template = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().max(2000).default(''),
  prompt: z.string().trim().min(1).max(20000),
  model: z.string().trim().min(1).max(150).default('Madhav'),
})

router.get('/:id', requireAuth, async (req,res,next) => {
  try {
    const workflow = await Workflow.findOne({_id:req.params.id,user_id:req.user.id})
    if (!workflow) return res.status(404).json({error:'Workflow not found'})
    res.json({workflow})
  } catch (err) { next(err) }
})

async function saveWorkflow(req,res,next) {
  const parsed = template.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({error:'Check the workflow name, model and prompt.'})
  try {
    const workflow = req.params.id
      ? await Workflow.findOneAndUpdate({_id:req.params.id,user_id:req.user.id},{$set:parsed.data},{returnDocument:'after'})
      : await Workflow.create({...parsed.data,user_id:req.user.id})
    if (!workflow) return res.status(404).json({error:'Workflow not found'})
    res.status(req.params.id ? 200 : 201).json({success:true,workflow:{...workflow.toObject(),id:workflow.id}})
  } catch (err) { next(err) }
}

router.post('/',requireAuth,saveWorkflow)
router.put('/:id',requireAuth,saveWorkflow)

// Delete a workflow
router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const workflow = await Workflow.findOneAndDelete({ _id: req.params.id, user_id: req.user.id })
    if (!workflow) {
      return res.status(404).json({ error: 'Workflow not found' })
    }
    res.json({ success: true, message: 'Workflow deleted successfully' })
  } catch (err) {
    next(err)
  }
})

router.use((err,req,res,next)=>{
  if (err.name === 'CastError') return res.status(400).json({error:'Invalid workflow ID'})
  next(err)
})

export default router
