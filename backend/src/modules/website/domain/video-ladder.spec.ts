import { isQuality, maxQuality, qualitiesFor } from './video-ladder';

describe('qualitiesFor', () => {
  const env = process.env.WEBSITE_VIDEO_MAX_QUALITY;
  afterEach(() => {
    process.env.WEBSITE_VIDEO_MAX_QUALITY = env;
  });

  it('offers every quality up to the source, never upscaling, at most 1440p by default', () => {
    delete process.env.WEBSITE_VIDEO_MAX_QUALITY;
    expect(qualitiesFor(3840, 2160)).toEqual([1440, 1080, 720, 480, 360]);
    expect(qualitiesFor(1920, 1080)).toEqual([1080, 720, 480, 360]);
    expect(qualitiesFor(1280, 720)).toEqual([720, 480, 360]);
  });

  it('makes 4K when the server allows it', () => {
    process.env.WEBSITE_VIDEO_MAX_QUALITY = '2160';
    expect(maxQuality()).toBe(2160);
    expect(qualitiesFor(3840, 2160)).toEqual([2160, 1440, 1080, 720, 480, 360]);
    process.env.WEBSITE_VIDEO_MAX_QUALITY = '999';
    expect(maxQuality()).toBe(1440);
  });

  it('uses the short side for vertical phone videos', () => {
    expect(qualitiesFor(1080, 1920)).toEqual([1080, 720, 480, 360]);
    expect(qualitiesFor(2160, 3840)).toEqual([1440, 1080, 720, 480, 360]);
  });

  it('keeps one quality for tiny videos and tolerates odd sizes', () => {
    expect(qualitiesFor(320, 240)).toEqual([360]);
    expect(qualitiesFor(1920, 1078)).toEqual([1080, 720, 480, 360]);
  });

  it('knows the ladder', () => {
    expect(isQuality(720)).toBe(true);
    expect(isQuality(721)).toBe(false);
  });
});
