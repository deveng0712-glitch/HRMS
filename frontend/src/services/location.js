const REVERSE_GEOCODE_URL = 'https://api.bigdatacloud.net/data/reverse-geocode-client';

export const getGeolocationErrorMessage = (error) => {
  switch (error?.code) {
    case 1:
      return 'Location permission was denied. Allow location access in your browser settings, then retry.';
    case 2:
      return 'Your current location is unavailable. Check your device location settings, then retry.';
    case 3:
      return 'Location request timed out. Move to an open area and retry.';
    default:
      return 'Unable to read your current location. Please retry.';
  }
};

export const getCurrentCoordinates = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) {
    reject(new Error('This browser does not support location access.'));
    return;
  }

  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      const latitude = Number(coords.latitude);
      const longitude = Number(coords.longitude);
      if (
        !Number.isFinite(latitude)
        || !Number.isFinite(longitude)
        || latitude < -90
        || latitude > 90
        || longitude < -180
        || longitude > 180
      ) {
        reject(new Error('The browser returned invalid current coordinates.'));
        return;
      }
      resolve({
        latitude,
        longitude,
        accuracy: Number.isFinite(Number(coords.accuracy)) ? Number(coords.accuracy) : null,
        capturedAt: new Date().toISOString(),
      });
    },
    (error) => reject(new Error(getGeolocationErrorMessage(error))),
    {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0,
    }
  );
});

export const parseBigDataCloudResponse = (response) => {
  const administrative = Array.isArray(response?.localityInfo?.administrative)
    ? response.localityInfo.administrative
    : [];
  const district = response?.district
    || administrative.find((item) => item?.order === 4)?.name
    || administrative.find((item) => item?.order === 5)?.name
    || response?.city
    || '';
  const area = response?.locality || response?.city || '';
  const city = response?.city || response?.locality || '';
  const address = {
    area,
    district,
    city,
    state: response?.principalSubdivision || '',
    country: response?.countryName || '',
    pinCode: response?.postcode || '',
  };
  const addressUnavailable = !Object.values(address).some((value) => String(value || '').trim());
  return { ...address, addressUnavailable };
};

export const reverseGeocode = async ({ latitude, longitude }) => {
  const url = new URL(REVERSE_GEOCODE_URL);
  url.searchParams.set('latitude', String(latitude));
  url.searchParams.set('longitude', String(longitude));
  url.searchParams.set('localityLanguage', 'en');

  const response = await fetch(url.toString(), {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error('Reverse geocoding request failed.');
  return parseBigDataCloudResponse(await response.json());
};

export const captureCurrentLocation = async ({
  getCoordinates = getCurrentCoordinates,
  geocode = reverseGeocode,
} = {}) => {
  const coordinates = await getCoordinates();
  try {
    const address = await geocode(coordinates);
    return { ...coordinates, ...address };
  } catch {
    return {
      ...coordinates,
      area: '',
      district: '',
      city: '',
      state: '',
      country: '',
      pinCode: '',
      addressUnavailable: true,
    };
  }
};
