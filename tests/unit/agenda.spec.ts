import { test, expect } from '@playwright/test';
import { ordinal, sectionOf, taskPath } from '../../src/todo/agenda';
import type { AppState } from '../../src/types';

// Local times, so these hold in any time zone.
const local = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h).getTime();

test('US-023: headings by calendar day, with weeks running Monday to Sunday', () => {
  const wed = local(2026, 12, 2); // Wednesday 2 Dec 2026, 10:00
  expect(sectionOf('2026-12-02T09:59', wed)).toBe('Overdue');
  expect(sectionOf('2026-12-01', wed)).toBe('Overdue');
  expect(sectionOf('2026-12-02', wed)).toBe('Today'); // no time: overdue from tomorrow
  expect(sectionOf('2026-12-02T23:59', wed)).toBe('Today');
  expect(sectionOf('2026-12-03', wed)).toBe('Tomorrow');
  expect(sectionOf('2026-12-06T23:00', wed)).toBe('This week'); // Sunday
  expect(sectionOf('2026-12-07', wed)).toBe('This month'); // next Monday
  expect(sectionOf('2027-01-01', wed)).toBe('Later');
  expect(sectionOf('2027-12-02', wed)).toBe('Later'); // same month, next year

  const sun = local(2026, 12, 6);
  expect(sectionOf('2026-12-07', sun)).toBe('Tomorrow');
  expect(sectionOf('2026-12-08', sun)).toBe('This month'); // the week ended today
  const mon = local(2026, 12, 7);
  expect(sectionOf('2026-12-13', mon)).toBe('This week');
  expect(sectionOf('2026-12-14', mon)).toBe('This month');
  // Tomorrow beats a new month; the rest of the week beats a new month too.
  const lastDay = local(2026, 12, 30); // Wednesday
  expect(sectionOf('2026-12-31', lastDay)).toBe('Tomorrow');
  expect(sectionOf('2027-01-02', lastDay)).toBe('This week');
  expect(sectionOf('2027-01-04', lastDay)).toBe('Later');
});

test('US-022: ordinals and task paths', () => {
  expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual([
    '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th'
  ]);
  const s = {
    tabs: [{ id: 't', title: 'Home' }],
    items: {
      f: { id: 'f', type: 'folder', parentId: 't', layouts: {}, data: { title: 'F' } },
      a: { id: 'a', type: 'todo', parentId: 't', layouts: {}, data: { title: 'Chores', entries: [] } },
      b: { id: 'b', type: 'todo', parentId: 'f', layouts: {}, data: { title: '', entries: [] } }
    },
    childOrder: {}
  } as unknown as AppState;
  expect(taskPath(s, 'a', 'Bins')).toBe('Home/Chores/Bins');
  expect(taskPath(s, 'b', 'Mop')).toBe('Home/To-do/Mop'); // inside a folder, untitled list
});
