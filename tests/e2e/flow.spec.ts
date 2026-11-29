import { readFileSync } from 'fs';
import { test, expect, Page } from '@playwright/test';
import { openFreshBoard, toggleEditMode, savedState, STORAGE_KEY } from './helpers';
import {
  addFlow,
  addShape,
  centreOf,
  connect,
  drag,
  edgePaths,
  flowData,
  labelEdge,
  moveNode,
  nodes,
  pointOnEdge,
  typeInShape,
  viewport
} from './flow-helpers';

// Two labelled shapes side by side, joined by an arrow, all made through the UI.
async function twoShapesAndArrow(page: Page) {
  const a = await addShape(page, 'rectangle');
  await moveNode(page, a, -110, 0);
  await typeInShape(page, a, 'Start');
  const b = await addShape(page, 'diamond');
  await moveNode(page, b, 110, 0);
  await typeInShape(page, b, 'Decide');
  await connect(page, a, b);
  await expect(edgePaths(page)).toHaveCount(1);
  return { a, b };
}

test('US-010: a new flowchart is an empty canvas with a shape toolbar; each shape holds text @smoke', async ({ page }) => {
  await openFreshBoard(page);
  await addFlow(page);
  await expect(nodes(page)).toHaveCount(0);
  const tools = page.getByRole('toolbar', { name: 'Flowchart tools' });
  for (const name of ['rectangle', 'rounded box', 'ellipse', 'diamond']) {
    await expect(tools.getByRole('button', { name: 'Add ' + name })).toBeVisible();
  }

  const shapes = ['rectangle', 'rounded box', 'ellipse', 'diamond'] as const;
  const kinds = ['rect', 'round', 'ellipse', 'diamond'];
  for (const [i, name] of shapes.entries()) {
    const n = await addShape(page, name);
    await moveNode(page, n, (i - 1.5) * 70, (i % 2) * 90 - 45);
    await typeInShape(page, n, 'Step ' + (i + 1));
  }
  const d = await flowData(page);
  expect(d.nodes.map((n: any) => n.shape)).toEqual(kinds);
  expect(d.nodes.map((n: any) => n.text)).toEqual(['Step 1', 'Step 2', 'Step 3', 'Step 4']);
  // Each one draws its own outline.
  await expect(nodes(page).nth(0).locator('svg rect')).toHaveCount(1);
  await expect(nodes(page).nth(2).locator('svg ellipse')).toHaveCount(1);
  await expect(nodes(page).nth(3).locator('svg polygon')).toHaveCount(1);

  // Escape abandons an edit; Shift+Enter makes a new line.
  await nodes(page).nth(0).dblclick();
  await page.keyboard.type('nope');
  await page.keyboard.press('Escape');
  await expect(nodes(page).nth(0)).toHaveText('Step 1');
  await nodes(page).nth(1).dblclick();
  await page.keyboard.type('Line A');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Line B');
  await page.keyboard.press('Enter');
  expect((await flowData(page)).nodes[1].text).toBe('Line A\nLine B');
});

test('US-010: shapes can be dragged and resized', async ({ page }) => {
  await openFreshBoard(page);
  await addFlow(page);
  const n = await addShape(page, 'rounded box');
  const start = (await flowData(page)).nodes[0];

  await moveNode(page, n, 60, 40);
  const moved = (await flowData(page)).nodes[0];
  expect(moved.x - start.x).toBeCloseTo(60, -1);
  expect(moved.y - start.y).toBeCloseTo(40, -1);

  // Selected shapes show resize handles; drag the bottom right one.
  await n.click();
  const corner = n.locator('.react-flow__resize-control.handle.bottom.right');
  await expect(corner).toBeVisible();
  await drag(page, await centreOf(corner), { x: (await centreOf(corner)).x + 50, y: (await centreOf(corner)).y + 30 });
  const sized = (await flowData(page)).nodes[0];
  expect(sized.w - moved.w).toBeCloseTo(50, -1);
  expect(sized.h - moved.h).toBeCloseTo(30, -1);
  const box = (await n.boundingBox())!;
  expect(box.width).toBeCloseTo(sized.w, 0);

  // It can't be shrunk away to nothing.
  await drag(page, await centreOf(corner), { x: box.x - 200, y: box.y - 200 });
  const tiny = (await flowData(page)).nodes[0];
  expect(tiny.w).toBeGreaterThanOrEqual(40);
  expect(tiny.h).toBeGreaterThanOrEqual(30);
});

test('US-010: dragging from a handle to another shape draws an arrow that stays attached', async ({ page }) => {
  await openFreshBoard(page);
  await addFlow(page);
  const { a, b } = await twoShapesAndArrow(page);
  const d = await flowData(page);
  expect(d.edges).toHaveLength(1);
  expect(d.edges[0]).toMatchObject({ source: d.nodes[0].id, target: d.nodes[1].id, sourceHandle: 'r', targetHandle: 'l' });
  // It is an arrow: it has an arrow head.
  await expect(edgePaths(page).first()).toHaveAttribute('marker-end', /url\(/);

  // Move both shapes; the arrow still starts and ends on them.
  await moveNode(page, a, -20, -80);
  await moveNode(page, b, 30, 70);
  const startPt = await pointOnEdge(page, 0, 0);
  const endPt = await pointOnEdge(page, 0, 1);
  const ah = await centreOf(a.locator('.react-flow__handle-right'));
  const bh = await centreOf(b.locator('.react-flow__handle-left'));
  expect(Math.hypot(startPt.x - ah.x, startPt.y - ah.y)).toBeLessThan(8);
  expect(Math.hypot(endPt.x - bh.x, endPt.y - bh.y)).toBeLessThan(8);

  // Dropped anywhere on a shape, the arrow attaches to the side facing the
  // shape it came from: a is straight above c, so that is c's top.
  const c = await addShape(page, 'ellipse');
  await moveNode(page, c, -110, 60);
  await connect(page, a, c, 'bottom');
  await expect(edgePaths(page)).toHaveCount(2);
  expect((await flowData(page)).edges[1]).toMatchObject({ sourceHandle: 'b', targetHandle: 't' });
  await page.locator('.react-flow__pane').click({ position: { x: 8, y: 60 } });
  await page.keyboard.press('Control+z');
  await expect(edgePaths(page)).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(nodes(page)).toHaveCount(2);

  // Dropping on empty canvas, or back on the same shape, makes no arrow.
  await a.hover();
  const h = await centreOf(a.locator('.react-flow__handle-bottom'));
  await drag(page, h, { x: h.x, y: h.y + 120 });
  await connect(page, a, a, 'top');
  expect((await flowData(page)).edges).toHaveLength(1);
});

test('US-010: editing a shape again selects its text, so typing replaces it (also after Escape or undo)', async ({ page }) => {
  await openFreshBoard(page);
  await addFlow(page);
  const a = await addShape(page, 'rectangle');
  await typeInShape(page, a, 'Start');
  for (const word of ['Begin', 'Go']) {
    // Typed and abandoned with Escape: the next edit starts from the saved text.
    await a.dblclick();
    await page.keyboard.type('zzz');
    await page.keyboard.press('Escape');
    await a.dblclick();
    await expect(page.getByLabel('Shape text')).toBeFocused();
    await page.keyboard.type(word);
    await page.keyboard.press('Enter');
    await expect(a).toHaveText(word);
  }
  // After an undo, the editor opens with the undone text.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(a).toHaveText('Begin');
  await a.dblclick();
  await expect(page.getByLabel('Shape text')).toHaveValue('Begin');
  await page.keyboard.type('End');
  await page.keyboard.press('Enter');
  await expect(a).toHaveText('End');
});

test('US-010: arrows can have a text label, edited by double-clicking the arrow', async ({ page }) => {
  await openFreshBoard(page);
  await addFlow(page);
  await twoShapesAndArrow(page);
  await labelEdge(page, 0, 'yes');
  await expect(page.locator('.flow-edge-label')).toHaveText('yes');
  expect((await flowData(page)).edges[0].label).toBe('yes');

  // Double-clicking the label edits it too; Escape keeps the old text.
  await page.locator('.flow-edge-label').dblclick();
  await page.keyboard.type('no');
  await page.keyboard.press('Escape');
  await expect(page.locator('.flow-edge-label')).toHaveText('yes');
  await page.locator('.flow-edge-label').dblclick();
  await page.keyboard.type('maybe');
  await page.keyboard.press('Enter');
  await expect(page.locator('.flow-edge-label')).toHaveText('maybe');

  // Clearing the label removes it.
  await page.locator('.flow-edge-label').dblclick();
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  await expect(page.locator('.flow-edge-label')).toHaveCount(0);
  expect((await flowData(page)).edges[0].label).toBeUndefined();
});

test('US-010: each shape has a fill colour from the colour picker, with readable text', async ({ page }) => {
  await openFreshBoard(page);
  await addFlow(page);
  const n = await addShape(page, 'ellipse');
  await typeInShape(page, n, 'Dark');
  const colourBtn = page.getByRole('button', { name: 'Shape colour' });

  await page.locator('.react-flow__pane').click({ position: { x: 10, y: 120 } });
  await expect(colourBtn).toBeDisabled();
  await n.click();
  await colourBtn.click();
  const pop = page.getByRole('dialog', { name: 'Shape colour' });
  await pop.locator('.color-swatch-btn[title="#1f2430"]').click();
  expect((await flowData(page)).nodes[0].color).toBe('#1f2430');
  await expect(n.locator('svg ellipse')).toHaveAttribute('fill', '#1f2430');
  await expect(n.locator('.flow-shape-text')).toHaveCSS('color', 'rgb(255, 255, 255)');

  await pop.locator('.color-swatch-btn[title="#eab308"]').click();
  await expect(n.locator('.flow-shape-text')).toHaveCSS('color', 'rgb(26, 26, 26)');
  expect((await flowData(page)).nodes[0].color).toBe('#eab308');
});

test('US-010: Delete, Backspace or the toolbar button removes the selected shape or arrow', async ({ page }) => {
  await openFreshBoard(page);
  await addFlow(page);
  const { a, b } = await twoShapesAndArrow(page);
  const c = await addShape(page, 'ellipse');
  await moveNode(page, c, 0, 110);
  await connect(page, b, c, 'bottom');
  await expect(edgePaths(page)).toHaveCount(2);

  // Selecting an arrow and pressing Delete removes only that arrow.
  const mid = await pointOnEdge(page, 1);
  await page.mouse.click(mid.x, mid.y);
  await page.keyboard.press('Delete');
  await expect(edgePaths(page)).toHaveCount(1);
  await expect(nodes(page)).toHaveCount(3);

  // Deleting a shape takes its arrows with it.
  await a.click();
  await page.keyboard.press('Backspace');
  await expect(nodes(page)).toHaveCount(2);
  await expect(edgePaths(page)).toHaveCount(0);

  // The toolbar button works too, and is disabled with nothing selected.
  await c.click();
  await page.getByRole('button', { name: 'Delete selected' }).click();
  await expect(nodes(page)).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Delete selected' })).toBeDisabled();
  const d = await flowData(page);
  expect(d.nodes.map((n: any) => n.text)).toEqual(['Decide']);
  expect(d.edges).toEqual([]);

  // Backspace while typing in a shape edits the text, it doesn't delete the shape.
  await b.dblclick();
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  await expect(nodes(page)).toHaveCount(1);
  await expect(b).toHaveText('Decid');
});

test('US-010: Ctrl/Cmd+scroll and the buttons zoom, dragging the background pans, Fit shows everything, plain scrolling is left to the page', async ({ page }) => {
  await openFreshBoard(page);
  await addFlow(page);
  await twoShapesAndArrow(page);
  const pane = page.locator('.react-flow__pane');
  const pc = await centreOf(pane);
  await page.mouse.move(pc.x, pc.y + 60);

  // Plain scrolling does not zoom or pan, and the page is free to scroll.
  await page.evaluate(() => {
    (window as any).__wheel = [];
    window.addEventListener('wheel', e => (window as any).__wheel.push(e.defaultPrevented));
  });
  const v0 = await viewport(page);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => page.evaluate(() => (window as any).__wheel.length)).toBe(1);
  expect(await page.evaluate(() => (window as any).__wheel[0])).toBe(false);
  expect(await viewport(page)).toEqual(v0);

  // Ctrl+scroll (also what a trackpad pinch sends) zooms in and out.
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await viewport(page)).zoom).toBeGreaterThan(v0.zoom * 1.2);
  const zoomed = (await viewport(page)).zoom;
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 300);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await viewport(page)).zoom).toBeLessThan(zoomed);

  // Cmd+scroll on a Mac.
  const beforeMeta = (await viewport(page)).zoom;
  await page.keyboard.down('Meta');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Meta');
  await expect.poll(async () => (await viewport(page)).zoom).toBeGreaterThan(beforeMeta * 1.2);

  // + and − buttons.
  const z1 = (await viewport(page)).zoom;
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(async () => (await viewport(page)).zoom).toBeGreaterThan(z1);
  const z2 = (await viewport(page)).zoom;
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await expect.poll(async () => (await viewport(page)).zoom).toBeLessThan(z2);

  // Dragging empty background pans the view and moves no shape.
  const shapesBefore = (await flowData(page)).nodes;
  const vp = await viewport(page);
  const pb = (await pane.boundingBox())!;
  await drag(page, { x: pb.x + 12, y: pb.y + pb.height - 12 }, { x: pb.x + 82, y: pb.y + pb.height - 52 });
  const panned = await viewport(page);
  expect(panned.x - vp.x).toBeCloseTo(70, -1);
  expect(panned.y - vp.y).toBeCloseTo(-40, -1);
  expect((await flowData(page)).nodes).toEqual(shapesBefore);

  // Zoom right in so shapes are off screen, then Fit brings them all back.
  for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Zoom in' }).click();
  const zoomedIn = await viewport(page);
  await page.getByRole('button', { name: 'Fit chart' }).click();
  await expect.poll(async () => (await viewport(page)).zoom).toBeLessThan(zoomedIn.zoom);
  const canvas = (await pane.boundingBox())!;
  for (const n of await nodes(page).all()) {
    const b = (await n.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(canvas.x - 1);
    expect(b.y).toBeGreaterThanOrEqual(canvas.y - 1);
    expect(b.x + b.width).toBeLessThanOrEqual(canvas.x + canvas.width + 1);
    expect(b.y + b.height).toBeLessThanOrEqual(canvas.y + canvas.height + 1);
  }

  // The view is saved: a reload shows the same view.
  const saved = await viewport(page);
  expect((await flowData(page)).viewport.zoom).toBeCloseTo(saved.zoom, 3);
  await page.reload();
  await expect(nodes(page)).toHaveCount(2);
  const after = await viewport(page);
  expect(after.zoom).toBeCloseTo(saved.zoom, 3);
  expect(after.x).toBeCloseTo(saved.x, 0);
  expect(after.y).toBeCloseTo(saved.y, 0);
});

test('US-010: board search finds flowcharts by title, shape text and arrow labels', async ({ page }) => {
  await openFreshBoard(page);
  await addFlow(page);
  await twoShapesAndArrow(page);
  await labelEdge(page, 0, 'approved');
  // A second item that should be filtered out.
  await toggleEditMode(page);
  await page.locator('.plus-cell').first().click();
  await page.getByRole('button', { name: /^☑\s*To-do/ }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await toggleEditMode(page);

  const search = page.getByPlaceholder(/Search/);
  const flows = page.locator('.item.type-flow');
  const todos = page.locator('.item.type-todo');
  for (const q of ['decide', 'APPROVED', 'flowchart']) {
    await search.fill(q);
    await expect(flows).toHaveCount(1);
    await expect(todos).toHaveCount(0);
  }
  await search.fill('nothing like this');
  await expect(flows).toHaveCount(0);
});

test('US-010: undo reverses add, move, resize, delete, text, colour and arrow changes, at least 50 steps', async ({ page }) => {
  test.setTimeout(90_000);
  await openFreshBoard(page);
  await addFlow(page);
  const undoBtn = page.getByRole('button', { name: 'Undo' });
  await expect(undoBtn).toBeDisabled();

  const snaps: any[] = [];
  const snap = async () => {
    const d = await flowData(page);
    snaps.push({ nodes: d.nodes, edges: d.edges });
  };
  await snap(); // empty
  const a = await addShape(page, 'rectangle');
  await snap();
  await moveNode(page, a, -110, 0);
  await snap();
  await typeInShape(page, a, 'A');
  await snap();
  const b = await addShape(page, 'ellipse');
  await snap();
  await moveNode(page, b, 110, 0);
  await snap();
  await connect(page, a, b);
  await snap();
  await labelEdge(page, 0, 'go');
  await snap();
  await b.click();
  await page.getByRole('button', { name: 'Shape colour' }).click();
  await page.locator('.flow-colour-pop .color-swatch-btn[title="#ef4444"]').click();
  await page.getByRole('button', { name: 'Shape colour' }).click();
  await snap();
  const corner = b.locator('.react-flow__resize-control.handle.bottom.right');
  const cc = await centreOf(corner);
  await drag(page, cc, { x: cc.x + 30, y: cc.y + 20 });
  await snap();
  await a.click();
  await page.keyboard.press('Delete');
  await snap();
  // Every step above is a different state.
  for (let i = 1; i < snaps.length; i++) expect(snaps[i]).not.toEqual(snaps[i - 1]);

  // Undo with the button and with Ctrl+Z alternately, checking each step.
  for (let i = snaps.length - 2; i >= 0; i--) {
    if (i % 2) await undoBtn.click();
    else {
      await page.locator('.react-flow__pane').click({ position: { x: 8, y: 60 } });
      await page.keyboard.press('Control+z');
    }
    await expect.poll(async () => {
      const d = await flowData(page);
      return { nodes: d.nodes, edges: d.edges };
    }).toEqual(snaps[i]);
  }
  await expect(undoBtn).toBeDisabled();
  await expect(nodes(page)).toHaveCount(0);

  // Ctrl+Z while typing in a shape is the text box's own undo, not the chart's.
  const c = await addShape(page, 'diamond');
  await c.dblclick();
  await page.keyboard.type('xy');
  await page.keyboard.press('Control+z');
  await expect(nodes(page)).toHaveCount(1);
  await page.keyboard.press('Escape');

  // 55 more steps, all undone.
  for (let i = 0; i < 55; i++) await page.getByRole('button', { name: 'Add rectangle' }).click();
  await expect(nodes(page)).toHaveCount(56);
  for (let i = 0; i < 56; i++) await undoBtn.click();
  await expect(nodes(page)).toHaveCount(0);
});

test('US-010: in edit mode the canvas is covered so the item can be moved', async ({ page }) => {
  await openFreshBoard(page);
  await addFlow(page);
  const n = await addShape(page, 'rectangle');
  await typeInShape(page, n, 'Keep');
  const before = await flowData(page);

  await toggleEditMode(page);
  await expect(page.locator('.item.type-flow .flow-tool').first()).toBeHidden();
  await expect(n).toHaveCSS('pointer-events', 'none');
  const state0 = await savedState(page);
  const id = Object.keys(state0.items)[0];
  const startX = state0.items[id].layouts[Object.keys(state0.items[id].layouts)[0]].x;
  await moveNode(page, n, 300, 0);
  await page.keyboard.press('Delete');
  const after = (await savedState(page)).items[id];
  expect(after.layouts[Object.keys(after.layouts)[0]].x).toBeGreaterThan(startX);
  expect(after.data.nodes).toEqual(before.nodes);
});

test('US-010: shapes, arrows, labels, colours and the view survive a reload and an Export then Import', async ({ page }) => {
  await openFreshBoard(page);
  await addFlow(page);
  const { b } = await twoShapesAndArrow(page);
  await labelEdge(page, 0, 'yes');
  await b.click();
  await page.getByRole('button', { name: 'Shape colour' }).click();
  await page.locator('.flow-colour-pop .color-swatch-btn[title="#22c55e"]').click();
  await page.getByRole('button', { name: 'Zoom out' }).click();
  const saved = await flowData(page);
  const vp = await viewport(page);

  const check = async () => {
    await expect(nodes(page)).toHaveCount(2);
    await expect(nodes(page).nth(0)).toHaveText('Start');
    await expect(nodes(page).nth(1)).toHaveText('Decide');
    await expect(nodes(page).nth(1).locator('svg polygon')).toHaveAttribute('fill', '#22c55e');
    await expect(edgePaths(page)).toHaveCount(1);
    await expect(page.locator('.flow-edge-label')).toHaveText('yes');
    const v = await viewport(page);
    expect(v.zoom).toBeCloseTo(vp.zoom, 3);
    expect(v.x).toBeCloseTo(vp.x, 0);
  };

  await page.reload();
  await check();

  await page.locator('.burger-btn').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export JSON' }).click()
  ]);
  const file = await download.path();
  const exported = JSON.parse(readFileSync(file!, 'utf8'));
  const flow = (Object.values(exported.items) as any[]).find(i => i.type === 'flow');
  expect(flow.data.nodes).toEqual(saved.nodes);
  expect(flow.data.edges).toEqual(saved.edges);
  expect(flow.data.viewport).toEqual(saved.viewport);

  await page.evaluate(k => localStorage.removeItem(k), STORAGE_KEY);
  await page.reload();
  await expect(page.locator('.item.type-flow')).toHaveCount(0);
  await page.locator('.burger-btn').click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: /Import JSON/ }).click()
  ]);
  await chooser.setFiles(file!);
  await check();
});
