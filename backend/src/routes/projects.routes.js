import Project from '../models/Project.js'
import express from 'express'
import { getProjects, createProject, updateProject, deleteProject } from '../controllers/projects.controller.js'
import { requireAuth } from '../middleware/auth.js'

const router = express.Router()

router.use(requireAuth)

router.get('/', getProjects)
router.get('/:id', async (req,res,next) => {
  try {
    const project = await Project.findOne({_id:req.params.id, user_id:req.user.id})
    if (!project) return res.status(404).json({error:'Project not found'})
    res.json(project)
  } catch (err) {
    if (err.name === 'CastError') return res.status(400).json({error:'Invalid project ID'})
    next(err)
  }
})
router.post('/', createProject)
router.put('/:id', updateProject)
router.delete('/:id', deleteProject)

export default router
