import { test, expect, Page } from '@playwright/test';
import { openFreshBoard, toggleEditMode, savedState } from './helpers';

const ID = 'jNQXAC9IVRw'; // "Me at the zoo": public and embeddable
const LINK = `https://youtu.be/${ID}?t=5`;

async function addVideo(page: Page, link: string) {
  await toggleEditMode(page);
  await page.locator('.plus-cell').first().click();
  await page.getByRole('button', { name: /Video/ }).click();
  const input = page.getByLabel('YouTube link');
  await input.fill(link);
  return input;
}

function videoItems(state: any) {
  return Object.values(state?.items || {}).filter((i: any) => i.type === 'video') as any[];
}

test('US-005: adds a video from a YouTube link and shows it outside edit mode @smoke', async ({ page }) => {
  await openFreshBoard(page);
  const input = await addVideo(page, LINK);
  await expect(page.locator('.field-error')).toHaveCount(0);
  await input.press('Enter');
  await toggleEditMode(page);
  await expect(page.locator('.item.edit')).toHaveCount(0);

  const frame = page.locator('iframe.item-video-frame');
  await expect(frame).toHaveAttribute(
    'src',
    `https://www.youtube-nocookie.com/embed/${ID}?rel=0&playsinline=1&start=5`
  );
  // Outside edit mode the player must receive clicks.
  await expect(frame).toHaveCSS('pointer-events', 'auto');
  await expect(page.getByRole('link', { name: /Open on YouTube/ })).toHaveAttribute(
    'href',
    `https://www.youtube.com/watch?v=${ID}&t=5s`
  );

  // Survives a reload.
  await page.reload();
  await expect(page.locator('iframe.item-video-frame')).toHaveCount(1);
});

test('US-005: an invalid link shows an error and is not saved', async ({ page }) => {
  await openFreshBoard(page);
  const input = await addVideo(page, 'https://vimeo.com/123456');
  await expect(page.locator('.field-error')).toContainText("isn't a YouTube video link");
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('button', { name: 'Close' }).click();

  const vids = videoItems(await savedState(page));
  expect(vids).toHaveLength(1);
  expect(vids[0].data.url).toBe('');
  expect(vids[0].data.videoId).toBe('');
  await expect(page.locator('iframe.item-video-frame')).toHaveCount(0);
  await expect(page.locator('.item-video-empty')).toBeVisible();
});

test('US-005: fixing a link after an error saves the valid one', async ({ page }) => {
  await openFreshBoard(page);
  const input = await addVideo(page, 'nope');
  await expect(page.locator('.field-error')).toBeVisible();
  await input.fill(`https://www.youtube.com/watch?v=${ID}`);
  await expect(page.locator('.field-error')).toHaveCount(0);
  await input.press('Enter');
  const vids = videoItems(await savedState(page));
  expect(vids[0].data.videoId).toBe(ID);
  expect(vids[0].data.start).toBe(0);
});

test('US-005: in edit mode the video is covered so it can be dragged', async ({ page }) => {
  await openFreshBoard(page);
  const input = await addVideo(page, LINK);
  await input.press('Enter');

  const frame = page.locator('iframe.item-video-frame');
  await expect(frame).toHaveCSS('pointer-events', 'none');

  const before = videoItems(await savedState(page))[0];
  const slotCount = Object.keys(before.layouts)[0];
  const startX = before.layouts[slotCount].x;

  const box = await frame.boundingBox();
  if (!box) throw new Error('video not visible');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(cx + i * 20, cy, { steps: 2 });
  await page.mouse.up();

  await expect
    .poll(async () => videoItems(await savedState(page))[0].layouts[slotCount].x)
    .toBeGreaterThan(startX);
});

// Talks to YouTube for real, so it needs internet access.
test('US-005: the embedded video actually plays @network', async ({ page }) => {
  test.setTimeout(60_000);
  await openFreshBoard(page);
  const input = await addVideo(page, LINK);
  await input.press('Enter');
  await toggleEditMode(page);

  const frame = page.locator('iframe.item-video-frame');
  const player = page.frameLocator('iframe.item-video-frame');
  await expect(player.locator('body')).toContainText('Me at the zoo', { timeout: 20_000 });
  // Click the middle of the player, where a person would press play. The
  // player ignores clicks until it has finished loading, so keep pressing
  // until the video reports it is playing.
  const box = await frame.boundingBox();
  if (!box) throw new Error('video not visible');
  const video = player.locator('video');
  await expect(video).toBeAttached({ timeout: 20_000 });
  await expect
    .poll(
      async () => {
        if (await video.evaluate((v: HTMLVideoElement) => !v.paused)) return true;
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await page.waitForTimeout(1500);
        return video.evaluate((v: HTMLVideoElement) => !v.paused);
      },
      { timeout: 30_000 }
    )
    .toBe(true);
  await expect
    .poll(
      async () => player.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime),
      { timeout: 20_000 }
    )
    .toBeGreaterThan(5);
});
