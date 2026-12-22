import { ArticleImage, reorderImages, sniffImage } from './article-images';

const img = (id: string, caption = ''): ArticleImage => ({ id, width: 100, height: 50, caption, ext: 'jpg', size: 1000 });

describe('sniffImage', () => {
  it('knows JPEG, PNG and WebP by their first bytes', () => {
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe('jpg');
    expect(sniffImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('png');
    expect(sniffImage(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1'))).toBe('webp');
  });

  it('rejects anything else, whatever its name', () => {
    expect(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(sniffImage(Buffer.from('GIF89a'))).toBeNull();
    expect(sniffImage(Buffer.alloc(0))).toBeNull();
  });
});

describe('reorderImages', () => {
  it('puts the listed pictures first, in that order, with new captions', () => {
    const r = reorderImages([img('a'), img('b'), img('c')], [{ id: 'c', caption: '  Bino  ' }, { id: 'a' }]);
    expect(r.map((i) => i.id)).toEqual(['c', 'a', 'b']);
    expect(r[0].caption).toBe('Bino');
  });

  it('ignores unknown and repeated ids and cuts long captions', () => {
    const r = reorderImages([img('a', 'eski'), img('b')], [{ id: 'x' }, { id: 'b', caption: 'y'.repeat(400) }, { id: 'b' }]);
    expect(r.map((i) => i.id)).toEqual(['b', 'a']);
    expect(r[0].caption).toHaveLength(300);
    expect(r[1].caption).toBe('eski');
  });
});
