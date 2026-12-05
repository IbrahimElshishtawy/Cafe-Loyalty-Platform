const EARTH_RADIUS_METERS = 6_371_000;

export function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Calculates great-circle distance in meters between two WGS84 coordinates using Haversine.
 */
export function haversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const radLat1 = toRadians(lat1);
  const radLat2 = toRadians(lat2);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(radLat1) *
      Math.cos(radLat2) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

export function isValidCoordinatePair(lat: number, lon: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return false;
  }
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return false;
  }
  // Reject Null Island (0, 0) as uninitialized/spoofed default coordinates
  if (Math.abs(lat) < 0.0001 && Math.abs(lon) < 0.0001) {
    return false;
  }
  return true;
}

export type GpsValidationErrorCode =
  | 'INVALID_COORDINATES'
  | 'BRANCH_LOCATION_NOT_CONFIGURED'
  | 'POOR_ACCURACY'
  | 'STALE_LOCATION'
  | 'FUTURE_TIMESTAMP'
  | 'OUTSIDE_RADIUS';

export type GpsValidationResult =
  | {
      ok: true;
      distanceMeters: number;
      distanceBucket: string;
    }
  | {
      ok: false;
      code: GpsValidationErrorCode;
      message: string;
      distanceMeters?: number;
      distanceBucket?: string;
    };

export function bucketDistanceMeters(distanceMeters: number): string {
  if (distanceMeters <= 25) return '0-25m';
  if (distanceMeters <= 50) return '26-50m';
  if (distanceMeters <= 100) return '51-100m';
  if (distanceMeters <= 250) return '101-250m';
  if (distanceMeters <= 1000) return '251-1000m';
  return '>1000m';
}

export interface ValidateGpsInput {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  capturedAt: Date;
  now: Date;
  branchLatitude: number | null;
  branchLongitude: number | null;
  allowedRadiusMeters: number;
  maxAccuracyMeters: number;
  maxLocationAgeSeconds: number;
  maxFutureSkewSeconds?: number;
}

export function validateGpsReading(input: ValidateGpsInput): GpsValidationResult {
  const {
    latitude,
    longitude,
    accuracyMeters,
    capturedAt,
    now,
    branchLatitude,
    branchLongitude,
    allowedRadiusMeters,
    maxAccuracyMeters,
    maxLocationAgeSeconds,
    maxFutureSkewSeconds = 5,
  } = input;

  if (!isValidCoordinatePair(latitude, longitude)) {
    return {
      ok: false,
      code: 'INVALID_COORDINATES',
      message: 'Submitted GPS coordinates are invalid.',
    };
  }

  if (
    branchLatitude === null ||
    branchLongitude === null ||
    !Number.isFinite(branchLatitude) ||
    !Number.isFinite(branchLongitude)
  ) {
    return {
      ok: false,
      code: 'BRANCH_LOCATION_NOT_CONFIGURED',
      message:
        'Branch location is not configured for GPS check-in. Please use cashier assistance.',
    };
  }

  if (!Number.isFinite(accuracyMeters) || accuracyMeters <= 0 || accuracyMeters > maxAccuracyMeters) {
    return {
      ok: false,
      code: 'POOR_ACCURACY',
      message: `Location accuracy must be within ${maxAccuracyMeters} meters.`,
    };
  }

  if (Number.isNaN(capturedAt.getTime())) {
    return {
      ok: false,
      code: 'STALE_LOCATION',
      message: 'Invalid location timestamp.',
    };
  }

  const ageMs = now.getTime() - capturedAt.getTime();
  if (ageMs < -maxFutureSkewSeconds * 1000) {
    return {
      ok: false,
      code: 'FUTURE_TIMESTAMP',
      message: 'Location timestamp cannot be in the future.',
    };
  }

  if (ageMs > maxLocationAgeSeconds * 1000) {
    return {
      ok: false,
      code: 'STALE_LOCATION',
      message: `Location reading is stale (older than ${maxLocationAgeSeconds} seconds). Please refresh your location.`,
    };
  }

  const distanceMeters = haversineDistanceMeters(
    latitude,
    longitude,
    branchLatitude,
    branchLongitude,
  );
  const distanceBucket = bucketDistanceMeters(distanceMeters);

  if (distanceMeters > allowedRadiusMeters) {
    return {
      ok: false,
      code: 'OUTSIDE_RADIUS',
      message: `You appear to be outside the allowed check-in area (${allowedRadiusMeters}m).`,
      distanceMeters: Math.round(distanceMeters),
      distanceBucket,
    };
  }

  return {
    ok: true,
    distanceMeters: Math.round(distanceMeters),
    distanceBucket,
  };
}
