import { fitWithin } from './photo';

describe('fitWithin', () => {
  it('reduce el lado mayor manteniendo proporción', () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ w: 1600, h: 1200 });
    expect(fitWithin(3000, 4000, 320)).toEqual({ w: 240, h: 320 });
  });

  it('no amplía imágenes pequeñas', () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ w: 800, h: 600 });
  });
});
