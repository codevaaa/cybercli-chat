// Pure logic for a chat's goal and credit budget. Budget enforcement is seamed (simulated) in this build;
// this module only validates and formats the value persisted per chat in desktop settings.

export interface ThreadGoal { goal: string; budgetCredits: number | null }

export const MAX_BUDGET_CREDITS = 1_000_000
export const isValidBudget = (n: number): boolean => Number.isFinite(n) && Number.isInteger(n) && n >= 0 && n <= MAX_BUDGET_CREDITS

export function parseGoal(raw: unknown): ThreadGoal | null {
  if (typeof raw !== 'string' || !raw) return null
  try {
    const v = JSON.parse(raw) as { goal?: unknown; budgetCredits?: unknown }
    const goal = typeof v.goal === 'string' ? v.goal.trim() : ''
    if (!goal) return null
    const budgetCredits = typeof v.budgetCredits === 'number' && isValidBudget(v.budgetCredits) ? v.budgetCredits : null
    return { goal, budgetCredits }
  } catch { return null }
}

export const serializeGoal = (goal: string, budgetCredits: number | null): string =>
  JSON.stringify({ goal: goal.trim(), budgetCredits: budgetCredits !== null && isValidBudget(budgetCredits) ? budgetCredits : null })

export const formatBudget = (budgetCredits: number | null): string =>
  budgetCredits === null ? 'no budget cap' : `${budgetCredits} credit${budgetCredits === 1 ? '' : 's'} cap`
