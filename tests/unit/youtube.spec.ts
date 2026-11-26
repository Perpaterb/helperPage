import { test, expect } from '@playwright/test';
import { parseYouTubeUrl, parseStartTime, embedUrl } from '../../src/youtube';

const ID = 'jNQXAC9IVRw';

test.describe('US-005: YouTube link parsing', () => {
  for (const [link, start] of [
    [`https://www.youtube.com/watch?v=${ID}`, 0],
    [`https://youtube.com/watch?v=${ID}&t=65`, 65],
    [`https://m.youtube.com/watch?v=${ID}&t=1m5s`, 65],
    [`youtube.com/watch?v=${ID}`, 0],
    [`https://youtu.be/${ID}?t=1h2m3s`, 3723],
    [`https://www.youtube.com/shorts/${ID}`, 0],
    [`https://www.youtube.com/embed/${ID}?start=42`, 42],
    [`https://www.youtube-nocookie.com/embed/${ID}`, 0],
    [`https://www.youtube.com/live/${ID}`, 0],
    [`  https://youtu.be/${ID}  `, 0]
  ] as const) {
    test(`accepts ${link.trim()}`, () => {
      expect(parseYouTubeUrl(link)).toEqual({ videoId: ID, start });
    });
  }

  for (const bad of [
    '',
    'not a link',
    'https://vimeo.com/123456',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/channel/UC1234567890',
    `https://evil.example/watch?v=${ID}`,
    `https://youtube.com.evil.example/watch?v=${ID}`
  ]) {
    test(`rejects "${bad}"`, () => {
      expect(parseYouTubeUrl(bad)).toBeNull();
    });
  }

  test('start time formats', () => {
    expect(parseStartTime('90')).toBe(90);
    expect(parseStartTime('90s')).toBe(90);
    expect(parseStartTime('2m')).toBe(120);
    expect(parseStartTime('garbage')).toBe(0);
    expect(parseStartTime(null)).toBe(0);
  });

  test('embed URL uses the privacy-enhanced host and carries the start time', () => {
    expect(embedUrl({ videoId: ID, start: 65 })).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?rel=0&playsinline=1&start=65`
    );
  });
});
