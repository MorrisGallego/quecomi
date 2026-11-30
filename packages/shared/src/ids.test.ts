import { expect, test } from 'bun:test';
import { uuidv7 } from './ids';

test('uuidv7 tiene formato, versión y variante correctos', () => {
  const id = uuidv7();
  expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('uuidv7 se ordena por tiempo', () => {
  const a = uuidv7(1_700_000_000_000);
  const b = uuidv7(1_700_000_000_001);
  expect(a < b).toBe(true);
});
