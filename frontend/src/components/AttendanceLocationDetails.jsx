import { MapPin } from 'lucide-react';

export const formatLocationSummary = (location) => {
  if (!location) return '—';
  const parts = [location.area, location.district].filter(Boolean);
  if (parts.length) return [...new Set(parts)].join(', ');
  if (location.addressUnavailable) return 'Address unavailable';
  return location.city || location.state || location.country || 'Coordinates available';
};

export const getOpenStreetMapUrl = (location) => (
  location
    ? `https://www.openstreetmap.org/?mlat=${location.latitude}&mlon=${location.longitude}#map=18/${location.latitude}/${location.longitude}`
    : ''
);

const AttendanceLocationDetails = ({ location, label }) => {
  if (!location) return '—';
  const mapUrl = getOpenStreetMapUrl(location);
  return (
    <div className="d-flex flex-column gap-2">
      <div>
        <strong>{label}:</strong>{' '}
        {location.addressUnavailable ? 'Address unavailable' : [
          location.area,
          location.district,
          location.city,
          location.state,
          location.country,
          location.pinCode,
        ].filter(Boolean).join(', ') || 'Address unavailable'}
      </div>
      <div>Latitude: {location.latitude}, Longitude: {location.longitude}</div>
      <div>Accuracy: {location.accuracy == null ? 'Unavailable' : `${Math.round(location.accuracy)} metres`}</div>
      {mapUrl && (
        <a
          className="btn btn-sm btn-outline-primary align-self-start"
          href={mapUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          <MapPin size={15} className="me-1" />View {label} on Map
        </a>
      )}
    </div>
  );
};

export default AttendanceLocationDetails;
