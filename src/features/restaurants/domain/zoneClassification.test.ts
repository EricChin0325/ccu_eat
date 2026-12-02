import { describe, expect, it } from 'vitest';
import { loadDiningZones } from '../data/restaurantRepository';
import {
  classifyRestaurantZone,
  distanceToPolygonBoundaryMeters,
  isPointInPolygon,
} from './zoneClassification';

describe('zoneClassification', () => {
  const zones = loadDiningZones();

  it('classifies real 大吃 (神農路 / 神農一街 / 神農二街 / 食凡) points into dachi', () => {
    const chiviens = classifyRestaurantZone(
      { coordinates: { lng: 120.47195, lat: 23.55471 }, address: '嘉義縣民雄鄉三興村神農路58號' },
      zones,
    );
    expect(chiviens.assignment.zoneId).toBe('dachi');
    expect(chiviens.assignment.method).toBe('geometry_match');

    const luchu = classifyRestaurantZone(
      { coordinates: { lng: 120.47263, lat: 23.55681 }, address: '嘉義縣民雄鄉神農一街19號' },
      zones,
    );
    expect(luchu.assignment.zoneId).toBe('dachi');
    expect(luchu.assignment.method).toBe('geometry_match');

    const haowei = classifyRestaurantZone(
      { coordinates: { lng: 120.47099, lat: 23.55664 }, address: '嘉義縣民雄鄉三興村神農二街7號' },
      zones,
    );
    expect(haowei.assignment.zoneId).toBe('dachi');
    expect(haowei.assignment.method).toBe('geometry_match');
  });

  it('classifies real 中吃 (裕農路北段 A-bao / 8鍋 / 三米藍) points into zhongchi', () => {
    const abao = classifyRestaurantZone(
      { coordinates: { lng: 120.46975, lat: 23.55796 }, address: '嘉義縣民雄鄉三興村裕農路189號' },
      zones,
    );
    expect(abao.assignment.zoneId).toBe('zhongchi');
    expect(abao.assignment.method).toBe('geometry_match');

    const samira = classifyRestaurantZone(
      { coordinates: { lng: 120.46977, lat: 23.55827 }, address: '嘉義縣民雄鄉三興村裕農路195號' },
      zones,
    );
    expect(samira.assignment.zoneId).toBe('zhongchi');
    expect(samira.assignment.method).toBe('geometry_match');
  });

  it('classifies real 小吃 bent corridor (升學路財哥 + 大學路一段123早餐屋 & 麥香堡) into xiaochi', () => {
    const caige = classifyRestaurantZone(
      { coordinates: { lng: 120.46869, lat: 23.55882 }, address: '嘉義縣民雄鄉三興村升學一街19號' },
      zones,
    );
    expect(caige.assignment.zoneId).toBe('xiaochi');
    expect(caige.assignment.method).toBe('geometry_match');

    const breakfast123 = classifyRestaurantZone(
      {
        coordinates: { lng: 120.46906, lat: 23.55894 },
        address: '嘉義縣民雄鄉三興村大學路一段437號',
      },
      zones,
    );
    expect(breakfast123.assignment.zoneId).toBe('xiaochi');
    expect(breakfast123.assignment.method).toBe('geometry_match');

    const maixiangbao = classifyRestaurantZone(
      {
        coordinates: { lng: 120.46964, lat: 23.55866 },
        address: '嘉義縣民雄鄉三興村大學路一段423號1樓',
      },
      zones,
    );
    expect(maixiangbao.assignment.zoneId).toBe('xiaochi');
    expect(maixiangbao.assignment.method).toBe('geometry_match');
  });

  it('classifies on-campus and extended-area restaurants accurately without forcing them into dachi/zhongchi/xiaochi', () => {
    const louisa = classifyRestaurantZone(
      {
        coordinates: { lng: 120.47216, lat: 23.56074 },
        address: '嘉義縣民雄鄉大學路一段168號（活動中心一樓）',
      },
      zones,
    );
    expect(louisa.assignment.zoneId).toBe('on_campus');

    const dasixi = classifyRestaurantZone(
      {
        coordinates: { lng: 120.47525, lat: 23.55693 },
        address: '嘉義縣民雄鄉三興村正義一街66號',
      },
      zones,
    );
    expect(dasixi.assignment.zoneId).toBe('extended_area');
  });

  it('flags boundary points near polygon edge or road-fallback matches as boundary_review', () => {
    // Point inside dachi but only ~3m from south edge (lat 23.55433)
    const nearSouthEdge = classifyRestaurantZone(
      { coordinates: { lng: 120.4718, lat: 23.55436 } },
      zones,
    );
    expect(nearSouthEdge.assignment.zoneId).toBe('dachi');
    expect(nearSouthEdge.assignment.status).toBe('boundary_review');

    // Point just south of 文學路 on 裕農路 (~12m outside zhongchi polygon)
    const southOfWenxue = classifyRestaurantZone(
      {
        coordinates: { lng: 120.4699, lat: 23.55729 },
        address: '嘉義縣民雄鄉三興村裕農路161號',
      },
      zones,
    );
    expect(southOfWenxue.assignment.zoneId).toBe('zhongchi');
    expect(southOfWenxue.assignment.method).toBe('road_address_match');
    expect(southOfWenxue.assignment.status).toBe('boundary_review');
  });

  it('respects PO manual override above geometry matching', () => {
    const overridden = classifyRestaurantZone(
      {
        coordinates: { lng: 120.47336, lat: 23.5562 },
        address: '嘉義縣民雄鄉富農路117附2號',
        manualOverride: {
          zoneId: 'dachi',
          reason: '產品負責人實地認定屬於大吃東側邊界',
          verifiedAt: '2026-12-01',
        },
      },
      zones,
    );
    expect(overridden.assignment.zoneId).toBe('dachi');
    expect(overridden.assignment.method).toBe('manual_override');
    expect(overridden.assignment.status).toBe('verified');
    expect(overridden.assignment.overrideReason).toContain('實地認定');
  });

  it('marks coordinates far outside CCU service area as unclassified / needs_review instead of nearest-center', () => {
    const farAway = classifyRestaurantZone(
      { coordinates: { lng: 120.425, lat: 23.555 }, address: '嘉義縣民雄鄉市區某處' },
      zones,
    );
    expect(farAway.assignment.zoneId).toBe('unclassified');
    expect(farAway.assignment.method).toBe('needs_review');
    expect(farAway.assignment.status).toBe('needs_review');
  });

  it('ensures the three core dining zone polygons do not overlap at their anchor points', () => {
    const [xiaochi, zhongchi, dachi] = zones;
    expect(isPointInPolygon(xiaochi!.center, zhongchi!.geometry)).toBe(false);
    expect(isPointInPolygon(zhongchi!.center, dachi!.geometry)).toBe(false);
    expect(isPointInPolygon(dachi!.center, zhongchi!.geometry)).toBe(false);
    expect(distanceToPolygonBoundaryMeters(dachi!.center, dachi!.geometry)).toBeGreaterThan(50);
  });
});
