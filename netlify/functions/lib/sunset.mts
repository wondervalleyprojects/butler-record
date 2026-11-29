// SUNSET — the pure solar calc behind the traveling toast (plan 04, ruling e).
// The synchronized moment is LOCAL sunset on the party date: a wave of toasts
// following the sun west around the planet, Wonder Valley among the last. One
// UTC instant would make everyone but one timezone a spectator; a sunset wave
// makes every backyard the center for its own minute. This function is the
// standard NOAA sunrise equation (Wikipedia "Sunrise equation"), sunset branch,
// implemented plainly and tested — no library, no network, no tracking. The
// page (party-night.html) mirrors this in-browser from the visitor's own
// consented city/geo or a manually typed one; nothing is ever sent anywhere.

const rad = Math.PI / 180;

function toJulian(date: Date): number {
  return date.getTime() / 86400000 + 2440587.5;
}
function fromJulian(j: number): Date {
  return new Date((j - 2440587.5) * 86400000);
}

// UTC Date of sunset for a latitude/longitude on a given calendar day. `date`
// may be a Date or a "yyyy-mm-dd" string (interpreted at UTC noon so the day is
// unambiguous). Returns null at the poles when the sun does not set that day.
export function sunsetUTC(lat: number, lon: number, date: Date | string): Date | null {
  const d = typeof date === "string" ? new Date(date + "T12:00:00Z") : date;
  const n = Math.round(toJulian(d) - 2451545.0 + 0.0008); // days since J2000, current cycle
  const Jstar = n - lon / 360; // mean solar noon at this longitude
  const M = (357.5291 + 0.98560028 * Jstar) % 360; // solar mean anomaly (deg)
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad); // equation of center
  const lambda = (M + C + 180 + 102.9372) % 360; // ecliptic longitude
  const Jtransit = 2451545.0 + Jstar + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * lambda * rad); // solar noon (Julian)
  const delta = Math.asin(Math.sin(lambda * rad) * Math.sin(23.44 * rad)) / rad; // sun declination (deg)
  const cosH =
    (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(delta * rad)) /
    (Math.cos(lat * rad) * Math.cos(delta * rad)); // hour angle cosine (−0.833° ≈ refraction + solar radius)
  if (cosH > 1 || cosH < -1) return null; // polar night / polar day
  const H = Math.acos(cosH) / rad; // hour angle (deg)
  const Jset = Jtransit + H / 360; // sunset = noon + half the day-arc
  return fromJulian(Jset);
}
