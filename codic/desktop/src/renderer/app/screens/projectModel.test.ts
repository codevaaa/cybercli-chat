import { describe, expect, it } from 'vitest'
import { arrangeProjects, projectDisplayName, projectMenuItems, togglePath } from './projectModel'
const p = (path: string, name: string) => ({ path, name })
describe('projectModel', () => {
  it('overrides the display name only when a non-empty one is set', () => {
    expect(projectDisplayName({ '/a': 'Alpha' }, '/a', 'a')).toBe('Alpha')
    expect(projectDisplayName({ '/a': '   ' }, '/a', 'a')).toBe('a')
    expect(projectDisplayName({}, '/a', 'a')).toBe('a')
  })
  it('splits pinned-first active projects from archived ones and applies name overrides', () => {
    const projects = [p('/a', 'Apple'), p('/b', 'Banana'), p('/c', 'Cherry')]
    const { active, archived } = arrangeProjects(projects, { names: { '/c': 'Zeta' }, pinned: ['/b'], archived: ['/a'] })
    expect(active.map((r) => r.path)).toEqual(['/b', '/c'])
    expect(active[0].pinned).toBe(true)
    expect(active[1].displayName).toBe('Zeta')
    expect(archived.map((r) => r.displayName)).toEqual(['Apple'])
  })
  it('labels menu items by state and toggles a path in a list', () => {
    expect(projectMenuItems(false, false).map((i) => i.id)).toEqual(['rename', 'pin', 'archive', 'delete'])
    expect(projectMenuItems(true, true).map((i) => i.label)).toEqual(['Rename', 'Unpin', 'Unarchive', 'Delete'])
    expect(projectMenuItems(false, false).find((i) => i.id === 'delete')?.danger).toBe(true)
    expect(togglePath(['x'], 'y')).toEqual(['x', 'y'])
    expect(togglePath(['x', 'y'], 'x')).toEqual(['y'])
  })
})
