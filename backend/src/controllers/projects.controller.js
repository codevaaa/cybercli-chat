import Project from '../models/Project.js'
import Thread from '../models/Thread.js'
import { z } from 'zod'

export const getProjects = async (req, res, next) => {
  try {
    const projects = await Project.find({ user_id: req.user.id }).sort({ updatedAt: -1 })
    res.json(projects)
  } catch (err) {
    if (err instanceof z.ZodError || err.name === 'CastError') return res.status(400).json({error:'Invalid project details.'})
    next(err)
  }
}

export const createProject = async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().trim().min(1).max(100),
      model: z.string().trim().min(1).max(150).optional(),
      description: z.string().max(2000).optional(),
      custom_instructions: z.string().max(5000).optional()
    })
    const { name, description, custom_instructions, model } = schema.parse(req.body)
    
    const project = new Project({
      user_id: req.user.id,
      name,
      model,
      description: description || '',
      custom_instructions: custom_instructions || ''
    })
    await project.save()
    res.status(201).json(project)
  } catch (err) {
    if (err instanceof z.ZodError || err.name === 'CastError') return res.status(400).json({error:'Invalid project details.'})
    next(err)
  }
}

export const updateProject = async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().trim().min(1).max(100).optional(),
      model: z.string().trim().min(1).max(150).optional(),
      description: z.string().max(2000).optional(),
      custom_instructions: z.string().max(5000).optional()
    })
    const updates = schema.parse(req.body)
    
    const project = await Project.findOneAndUpdate(
      { _id: req.params.id, user_id: req.user.id },
      { $set: updates },
      { returnDocument: 'after' }
    )
    if (!project) return res.status(404).json({ error: 'Project not found' })
    res.json(project)
  } catch (err) {
    if (err instanceof z.ZodError || err.name === 'CastError') return res.status(400).json({error:'Invalid project details.'})
    next(err)
  }
}

export const deleteProject = async (req, res, next) => {
  try {
    const project = await Project.findOneAndDelete({ _id: req.params.id, user_id: req.user.id })
    if (!project) return res.status(404).json({ error: 'Project not found' })
    await Thread.updateMany({user_id:req.user.id, project_id:project._id}, {$set:{project_id:null}})
    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError || err.name === 'CastError') return res.status(400).json({error:'Invalid project details.'})
    next(err)
  }
}
