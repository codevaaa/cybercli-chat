import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import * as orgController from '../controllers/org.js'

const router = Router()

// All org routes require authentication
router.use(requireAuth)
router.use((req,res,next) => {
  if (req.user.viaApiKey) return res.status(403).json({error:'Sign in to manage organizations.'})
  next()
})
router.param('orgId', orgController.loadOrganization)
router.param('memberId', orgController.validateId)

// Get all orgs the user is a member of
router.get('/', orgController.getMyOrgs)

// Get specific org details (including members)
router.get('/:orgId', orgController.getOrgDetails)

// Update org settings (admin only)
router.put('/:orgId', orgController.updateOrgSettings)

router.post('/:orgId/invitations/:memberId', orgController.respondToInvite)
router.patch('/:orgId/members/:memberId', orgController.changeRole)

// Member management (admin only)
router.post('/:orgId/members/invite', orgController.inviteMember)
router.delete('/:orgId/members/:memberId', orgController.removeMember)

// DEV BYPASS: Allow users to instantly upgrade to team for testing when Stripe is not configured
router.post('/dev-bypass', async (req, res) => {
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
  if (process.env.NODE_ENV !== 'development' || !local || req.headers.forwarded || req.headers['x-forwarded-for']) {
    return res.sendStatus(404)
  }
  try {
    const { default: User } = await import('../models/User.js')
    const { default: Organization } = await import('../models/Organization.js')
    const { default: OrganizationMember } = await import('../models/OrganizationMember.js')

    const userId = req.user.id;
    const planType = req.body.plan === 'enterprise' ? 'enterprise' : 'team';
    
    let userDoc = await User.findOne({ supabase_id: userId });
    
    if (!userDoc) {
       // Auto-create user if they somehow bypassed auth/sync
       userDoc = await User.create({
         supabase_id: userId,
         email: req.user.email || `test-${userId}@example.com`,
         plan: planType
       });
    }

    userDoc.plan = planType;
    await userDoc.save();

    const orgName = `${userDoc.full_name || 'Test'} ${planType === 'enterprise' ? 'Enterprise' : 'Team'}`;
    
    let org = await Organization.findOne({ owner_id: userDoc._id, plan: planType });
    if (!org) {
      org = await Organization.create({
        name: orgName,
        owner_id: userDoc._id,
        plan: planType,
        seats_standard: 5,
        seats_premium: 2,
        billing_email: userDoc.email
      });
    }

    const member = await OrganizationMember.findOne({ org_id: org._id, user_id: userDoc._id });
    if (!member) {
      await OrganizationMember.create({
        org_id: org._id,
        user_id: userDoc._id,
        role: 'owner',
        seat_type: 'premium'
      });
    }

    // Attempt to update Supabase Auth if available
    try {
      const supabase = (await import('../config/supabase.js')).default;
      if (supabase) {
         await supabase.auth.admin.updateUserById(userId, { user_metadata: { plan_tier: planType } });
      }
    } catch (e) {}

    res.json({ success: true, message: 'Upgraded to Team successfully via bypass!' });
  } catch {
    res.status(500).json({ error: 'Could not set up a development organization.' })
  }
})

export default router
