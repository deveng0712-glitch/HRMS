import assert from 'node:assert/strict';
import test from 'node:test';
import {
  captureCurrentLocation,
  getGeolocationErrorMessage,
  parseBigDataCloudResponse,
} from './location.js';

test('getGeolocationErrorMessage provides permission and retry instructions', () => {
  assert.match(getGeolocationErrorMessage({ code: 1 }), /permission was denied/i);
  assert.match(getGeolocationErrorMessage({ code: 2 }), /unavailable/i);
  assert.match(getGeolocationErrorMessage({ code: 3 }), /timed out/i);
});

test('parseBigDataCloudResponse maps free API fields to attendance location fields', () => {
  const parsed = parseBigDataCloudResponse({
    locality: 'MG Road',
    city: 'Bengaluru',
    principalSubdivision: 'Karnataka',
    countryName: 'India',
    postcode: '560001',
    localityInfo: {
      administrative: [
        { order: 3, name: 'Karnataka' },
        { order: 4, name: 'Bengaluru Urban' },
      ],
    },
  });

  assert.deepEqual(parsed, {
    area: 'MG Road',
    district: 'Bengaluru Urban',
    city: 'Bengaluru',
    state: 'Karnataka',
    country: 'India',
    pinCode: '560001',
    addressUnavailable: false,
  });
});

test('parseBigDataCloudResponse marks empty reverse geocoding results unavailable', () => {
  assert.deepEqual(parseBigDataCloudResponse({}), {
    area: '',
    district: '',
    city: '',
    state: '',
    country: '',
    pinCode: '',
    addressUnavailable: true,
  });
});

test('captureCurrentLocation preserves coordinates when reverse geocoding fails', async () => {
  const coordinates = {
    latitude: 12.9717,
    longitude: 77.5947,
    accuracy: 18,
    capturedAt: '2026-12-18T08:00:00.000Z',
  };
  const location = await captureCurrentLocation({
    getCoordinates: async () => coordinates,
    geocode: async () => {
      throw new Error('Reverse geocoding unavailable');
    },
  });

  assert.deepEqual(location, {
    ...coordinates,
    area: '',
    district: '',
    city: '',
    state: '',
    country: '',
    pinCode: '',
    addressUnavailable: true,
  });
});
