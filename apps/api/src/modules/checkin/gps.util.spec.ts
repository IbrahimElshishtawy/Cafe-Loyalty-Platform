import {
  bucketDistanceMeters,
  haversineDistanceMeters,
  isValidCoordinatePair,
  validateGpsReading,
} from './gps.util';

describe('gps.util', () => {
  const branchLat = 30.0444;
  const branchLon = 31.2357;
  const now = new Date('2026-12-05T12:00:00.000Z');

  it('computes Haversine distance accurately', () => {
    expect(haversineDistanceMeters(branchLat, branchLon, branchLat, branchLon)).toBe(0);
    // ~0.00018 degrees latitude is ~20 meters
    const dist20 = haversineDistanceMeters(branchLat, branchLon, branchLat + 0.00018, branchLon);
    expect(dist20).toBeGreaterThan(15);
    expect(dist20).toBeLessThan(25);
    // ~0.001 degrees latitude is ~111 meters
    const dist111 = haversineDistanceMeters(branchLat, branchLon, branchLat + 0.001, branchLon);
    expect(dist111).toBeGreaterThan(100);
    expect(dist111).toBeLessThan(120);
  });

  it('rejects invalid and null-island coordinates', () => {
    expect(isValidCoordinatePair(0, 0)).toBe(false);
    expect(isValidCoordinatePair(91, 31)).toBe(false);
    expect(isValidCoordinatePair(30, -181)).toBe(false);
    expect(isValidCoordinatePair(Number.NaN, 31)).toBe(false);
    expect(isValidCoordinatePair(30.0444, 31.2357)).toBe(true);
  });

  it('accepts valid GPS reading within radius, accuracy, and freshness limits', () => {
    const res = validateGpsReading({
      latitude: branchLat + 0.0001,
      longitude: branchLon,
      accuracyMeters: 18,
      capturedAt: new Date(now.getTime() - 5_000),
      now,
      branchLatitude: branchLat,
      branchLongitude: branchLon,
      allowedRadiusMeters: 50,
      maxAccuracyMeters: 50,
      maxLocationAgeSeconds: 15,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.distanceMeters).toBeLessThanOrEqual(50);
      expect(res.distanceBucket).toBe('0-25m');
    }
  });

  it('rejects poor accuracy, stale location, future timestamp, and outside radius', () => {
    const poorAcc = validateGpsReading({
      latitude: branchLat,
      longitude: branchLon,
      accuracyMeters: 80,
      capturedAt: now,
      now,
      branchLatitude: branchLat,
      branchLongitude: branchLon,
      allowedRadiusMeters: 50,
      maxAccuracyMeters: 50,
      maxLocationAgeSeconds: 15,
    });
    expect(poorAcc.ok).toBe(false);
    if (!poorAcc.ok) expect(poorAcc.code).toBe('POOR_ACCURACY');

    const stale = validateGpsReading({
      latitude: branchLat,
      longitude: branchLon,
      accuracyMeters: 10,
      capturedAt: new Date(now.getTime() - 25_000),
      now,
      branchLatitude: branchLat,
      branchLongitude: branchLon,
      allowedRadiusMeters: 50,
      maxAccuracyMeters: 50,
      maxLocationAgeSeconds: 15,
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.code).toBe('STALE_LOCATION');

    const future = validateGpsReading({
      latitude: branchLat,
      longitude: branchLon,
      accuracyMeters: 10,
      capturedAt: new Date(now.getTime() + 20_000),
      now,
      branchLatitude: branchLat,
      branchLongitude: branchLon,
      allowedRadiusMeters: 50,
      maxAccuracyMeters: 50,
      maxLocationAgeSeconds: 15,
    });
    expect(future.ok).toBe(false);
    if (!future.ok) expect(future.code).toBe('FUTURE_TIMESTAMP');

    const outside = validateGpsReading({
      latitude: branchLat + 0.002,
      longitude: branchLon,
      accuracyMeters: 10,
      capturedAt: now,
      now,
      branchLatitude: branchLat,
      branchLongitude: branchLon,
      allowedRadiusMeters: 50,
      maxAccuracyMeters: 50,
      maxLocationAgeSeconds: 15,
    });
    expect(outside.ok).toBe(false);
    if (!outside.ok) expect(outside.code).toBe('OUTSIDE_RADIUS');
  });

  it('buckets distance cleanly without exposing raw coordinates', () => {
    expect(bucketDistanceMeters(10)).toBe('0-25m');
    expect(bucketDistanceMeters(45)).toBe('26-50m');
    expect(bucketDistanceMeters(80)).toBe('51-100m');
    expect(bucketDistanceMeters(2000)).toBe('>1000m');
  });
});
