import { Page, Locator, expect } from '@playwright/test';
import { toggleEditMode, savedState } from './helpers';

// Adds a flowchart through the Add Item popup and leaves edit mode.
export async function addFlow(page: Page) {
  await toggleEditMode(page);
  await page.locator('.plus-cell').first().click();
  await page.getByRole('button', { name: /Flowchart/ }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await toggleEditMode(page);
  await expect(page.locator('.item.edit')).toHaveCount(0);
  await expect(page.locator('.item-flow .react-flow')).toHaveCount(1);
}

export const nodes = (page: Page) => page.locator('.react-flow__node');
export const edgePaths = (page: Page) => page.locator('.react-flow__edge-path');

export async function flowData(page: Page): Promise<any> {
  const s = await savedState(page);
  return (Object.values(s.items) as any[]).find(i => i.type === 'flow').data;
}

export async function addShape(page: Page, name: 'rectangle' | 'rounded box' | 'ellipse' | 'diamond') {
  // Wait for a shape ID that wasn't there before, rather than counting, so a
  // shape still being removed from the page (after an undo) can't confuse it.
  const ids = () => nodes(page).evaluateAll(els => els.map(e => e.getAttribute('data-id')!));
  const before = new Set(await ids());
  await page.getByRole('button', { name: 'Add ' + name }).click();
  let id = '';
  await expect
    .poll(async () => {
      const fresh = (await ids()).filter(i => !before.has(i));
      id = fresh[0] || '';
      return fresh.length;
    })
    .toBe(1);
  // Pin it by its ID, so it still finds this shape after others are deleted.
  return page.locator(`.react-flow__node[data-id="${id}"]`);
}

export async function centreOf(loc: Locator) {
  const b = (await loc.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

// Drag with the mouse the way a person does: press, move in steps, release.
export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  // Small steps: React Flow starts a drag on the first move, so that step's
  // distance is not part of the drag.
  await page.mouse.move(to.x, to.y, { steps: 25 });
  await page.mouse.up();
}

export async function moveNode(page: Page, node: Locator, dx: number, dy: number) {
  const c = await centreOf(node);
  await drag(page, c, { x: c.x + dx, y: c.y + dy });
}

export async function typeInShape(page: Page, node: Locator, text: string) {
  await node.dblclick();
  await expect(page.getByLabel('Shape text')).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(node).toContainText(text);
}

// Drag from one side handle of `from` and drop on the middle of `to`.
export async function connect(page: Page, from: Locator, to: Locator, side = 'right') {
  await from.hover();
  const handle = from.locator(`.react-flow__handle-${side}`);
  await drag(page, await centreOf(handle), await centreOf(to));
}

// Screen point on an arrow, part way along it (0 = start, 1 = end).
export async function pointOnEdge(page: Page, index = 0, t = 0.5) {
  return edgePaths(page)
    .nth(index)
    .evaluate((el, t) => {
      const p = el as SVGPathElement;
      const pt = p.getPointAtLength(p.getTotalLength() * t);
      const m = p.getScreenCTM()!;
      return { x: pt.x * m.a + pt.y * m.c + m.e, y: pt.x * m.b + pt.y * m.d + m.f };
    }, t);
}

export async function viewport(page: Page) {
  const t = await page.locator('.react-flow__viewport').evaluate(el => (el as HTMLElement).style.transform);
  const m = /translate\(([-\d.e]+)px,\s*([-\d.e]+)px\)\s*scale\(([-\d.e]+)\)/.exec(t);
  if (!m) throw new Error('unexpected transform ' + t);
  return { x: +m[1], y: +m[2], zoom: +m[3] };
}

export async function labelEdge(page: Page, index: number, text: string) {
  const p = await pointOnEdge(page, index);
  await page.mouse.dblclick(p.x, p.y);
  await expect(page.getByLabel('Arrow label')).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}
