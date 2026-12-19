import { it, expect } from 'vitest';
import { loadProductionRestaurants } from '../restaurants/data/restaurantRepository';
import { nextPin } from './nextPin';
it('港飲港食與 Amina 共址輪選，不帶入好味軒或已被篩掉的店家', () => {
  const { restaurants } = loadProductionRestaurants();
  const a = 'ccu-dachi-gangyin',
    b = 'ccu-dachi-amina',
    c = 'ccu-dachi-haoweixuan';
  expect(nextPin(restaurants, b, null)).toEqual(a);
  expect(nextPin(restaurants, a, a)).toEqual(b);
  expect(nextPin(restaurants, b, b)).toEqual(a);
  expect(nextPin(restaurants, c, b)).toEqual(c);
  expect(
    nextPin(
      restaurants.filter((r) => r.id !== a),
      b,
      b,
    ),
  ).toEqual(b);
});
