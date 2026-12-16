import { Router } from 'express'
import { z } from 'zod'
import { requireAuth } from '../middleware/auth.js'
import { stripe } from '../config/stripe.js'
import supabase from '../config/supabase.js'
import Organization from '../models/Organization.js'
import OrganizationMember from '../models/OrganizationMember.js'
import User from '../models/User.js'

const router = Router()

// Never substitute monthly charges when the user selected annual billing.
const prices = {
  pro: { monthly: process.env.STRIPE_PRO_PRICE_ID, yearly: process.env.STRIPE_PRO_YEARLY_PRICE_ID },
  max: { monthly: process.env.STRIPE_MAX_PRICE_ID, yearly: process.env.STRIPE_MAX_YEARLY_PRICE_ID },
  standard: { monthly: process.env.STRIPE_TEAM_STANDARD_PRICE_ID, yearly: process.env.STRIPE_TEAM_STANDARD_YEARLY_PRICE_ID },
  premium: { monthly: process.env.STRIPE_TEAM_PREMIUM_PRICE_ID, yearly: process.env.STRIPE_TEAM_PREMIUM_YEARLY_PRICE_ID },
}

const quantity = z.number().int().min(0).max(150)
const teamSeats = z.object({ standard: quantity, premium: quantity }).strict()
  .refine(({standard, premium}) => standard + premium >= 1 && standard + premium <= 150)
const checkout = z.object({
  plan: z.enum(['pro', 'max', 'team']).default('pro'),
  billing: z.enum(['monthly', 'yearly']).default('monthly'),
  seats: teamSeats.optional(),
}).strict().refine(({plan, seats}) => plan === 'team' || !seats)

const billingPage = () => new URL('/settings/billing', process.env.FRONTEND_URL?.split(',')[0]).href

async function getOrCreateCustomer({id, email}) {
  // Auth sign-in and checkout can race on first use.
  const user = await User.findOneAndUpdate({supabase_id: id}, {$setOnInsert: {email}},
    {returnDocument: 'after', upsert: true}).select('+stripe_customer_id')
  if (user.stripe_customer_id) return user.stripe_customer_id

  const customer = await stripe.customers.create({
    email: user.email || email,
    metadata: {user_id: id},
  }, {idempotencyKey: 'customer-' + user._id})
  const saved = await User.findOneAndUpdate({_id: user._id, stripe_customer_id: null},
    {$set: {stripe_customer_id: customer.id}}, {returnDocument: 'after'}).select('+stripe_customer_id')
  if (saved) return saved.stripe_customer_id
  return (await User.findById(user._id).select('+stripe_customer_id').orFail()).stripe_customer_id
}

router.use(requireAuth, (req, res, next) => {
  if (req.user.viaApiKey) return res.status(403).json({error: 'Sign in to manage billing.'})
  if (!stripe) return res.status(503).json({error: 'Stripe not configured'})
  next()
})

router.post('/checkout', async (req, res) => {
  const parsed = checkout.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({error: 'Choose a valid plan, billing interval and 1–150 team seats.'})
  const {plan, billing, seats = {standard: 1, premium: 0}} = parsed.data
  const quantities = plan === 'team' ? seats : {[plan]: 1}
  const line_items = Object.entries(quantities).filter(([, count]) => count > 0)
    .map(([tier, quantity]) => ({price: prices[tier][billing], quantity}))
  if (line_items.some(item => !item.price)) {
    return res.status(503).json({error: 'Pricing is unavailable for this billing interval and selection.'})
  }
  const metadata = {user_id: req.user.id, plan, billing}
  if (plan === 'team') {
    metadata.standard = String(seats.standard)
    metadata.premium = String(seats.premium)
  }
  try {
    const page = billingPage()
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: await getOrCreateCustomer(req.user),
      line_items,
      success_url: page + '?success=true',
      cancel_url: page + '?canceled=true',
      client_reference_id: req.user.id,
      metadata,
      subscription_data: {metadata},
      allow_promotion_codes: true,
    })
    res.json({url: session.url})
  } catch {
    res.status(502).json({error: 'Unable to start checkout. Please try again.'})
  }
})

router.post('/portal', async (req, res) => {
  try {
    const user = await User.findOne({supabase_id: req.user.id}).select('+stripe_customer_id')
    if (!user?.stripe_customer_id) return res.status(404).json({error: 'No billing account found.'})
    const session = await stripe.billingPortal.sessions.create({
      customer: user.stripe_customer_id, return_url: billingPage(),
    })
    res.json({url: session.url})
  } catch {
    res.status(502).json({error: 'Unable to open billing. Please try again.'})
  }
})

// Quantities come from the current paid subscription, including any portal changes.
function purchasedSeats(items) {
  const seats = {standard: 0, premium: 0}
  for (const item of items.data) {
    const id = item.price?.id
    const tier = Object.keys(seats).find(key => id && Object.values(prices[key]).includes(id))
    if (!tier || !Number.isInteger(item.quantity) || item.quantity < 1) throw new Error('Unknown team item')
    seats[tier] += item.quantity
  }
  if (items.has_more) throw new Error('Incomplete team items')
  return teamSeats.parse(seats)
}

async function provisionTeam(user, sub) {
  const {standard, premium} = purchasedSeats(sub.items)
  const filter = {stripe_subscription_id: sub.id}
  const details = {status: sub.status, seats_standard: standard, seats_premium: premium}
  let org = await Organization.findOne(filter)
  if (!org) {
    try {
      org = await Organization.create({
        ...filter, ...details, name: (user.name || 'My') + ' Team',
        owner_id: user._id, plan: 'team', stripe_customer_id: sub.customer, billing_email: user.email,
      })
    } catch (error) {
      // The unique subscription index arbitrates concurrent webhook deliveries.
      if (error.code !== 11000) throw error
      org = await Organization.findOne(filter).orFail()
    }
  }
  if (!org.owner_id.equals(user._id)) throw new Error('Subscription owner mismatch')
  await Organization.updateOne({_id: org._id}, {$set: details})
  // Retrying after a failed member insert must repair the existing organization.
  const membership = {org_id: org._id, user_id: user._id}
  const update = {$setOnInsert: {role: 'owner', status: 'active'}}
  // Preserve a legitimate seat assignment on replay, switching only if its tier no longer exists.
  if (standard && premium) update.$setOnInsert.seat_type = 'premium'
  else update.$set = {seat_type: premium ? 'premium' : 'standard'}
  await OrganizationMember.updateOne(membership, update, {upsert: true})
}

async function syncSubscription(sub) {
  const {user_id: userId, plan} = sub.metadata || {}
  if (!userId || !['pro', 'max', 'team'].includes(plan)) return
  if (!sub.id || typeof sub.customer !== 'string') throw new Error('Invalid subscription')
  const user = await User.findOne({supabase_id: userId}).select('+stripe_customer_id +stripe_subscription_id').orFail()
  if (user.stripe_customer_id && user.stripe_customer_id !== sub.customer) throw new Error('Customer mismatch')
  const active = ['active', 'trialing'].includes(sub.status)
  if (plan === 'team') {
    if (active) await provisionTeam(user, sub)
    else {
      const status = ['canceled', 'incomplete_expired'].includes(sub.status) ? 'canceled' : 'past_due'
      await Organization.updateOne({stripe_subscription_id: sub.id, owner_id: user._id}, {$set: {status}})
    }
  }
  if (!active && user.stripe_subscription_id && user.stripe_subscription_id !== sub.id) return
  const nextPlan = active ? plan : 'free'
  await User.updateOne({_id: user._id}, {$set: {
    plan: nextPlan, stripe_customer_id: sub.customer, stripe_subscription_id: sub.id,
  }})
  // resolveUserPlan reads the users table. JWT metadata is used by older clients.
  const {error} = await supabase.from('users').upsert({id: userId, plan: nextPlan})
  if (error) throw error
  const result = await supabase.auth.admin.updateUserById(userId, {user_metadata: {plan_tier: nextPlan}})
  if (result.error) throw result.error
}

// Mounted separately in server.js with the raw request body.
export async function handleWebhook(req, res) {
  if (!stripe) return res.status(503).json({error: 'Stripe not configured'})
  let event
  try {
    event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET)
  } catch {
    return res.status(400).json({error: 'Invalid webhook signature.'})
  }
  try {
    const object = event.data.object
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        if (object.mode !== 'subscription' || !['paid', 'no_payment_required'].includes(object.payment_status)) break
        // A delayed session event must not reactivate a canceled subscription.
        const sub = await stripe.subscriptions.retrieve(object.subscription)
        if (object.customer !== sub.customer || object.client_reference_id !== sub.metadata?.user_id) {
          throw new Error('Checkout mismatch')
        }
        await syncSubscription(sub)
        break
      }
      case 'customer.subscription.updated':
        if (object.metadata?.user_id) await syncSubscription(await stripe.subscriptions.retrieve(object.id))
        break
      case 'customer.subscription.deleted':
        await syncSubscription({...object, status: 'canceled'})
        break
    }
    res.json({received: true})
  } catch {
    // Acknowledge only completed writes so a delivery can repair partial failures.
    res.status(500).json({error: 'Subscription synchronization failed.'})
  }
}

export default router
