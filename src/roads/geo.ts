/** Flat local frame around a point: x = east, z = south, metres. */
const DEG_M = 111195;
export interface LatLon { lat: number; lon: number }
export class Frame {
  private kx: number;
  constructor(readonly origin: LatLon) { this.kx = DEG_M * Math.cos((origin.lat * Math.PI) / 180); }
  x(lon: number) { return (lon - this.origin.lon) * this.kx; }
  z(lat: number) { return (this.origin.lat - lat) * DEG_M; }
  lon(x: number) { return this.origin.lon + x / this.kx; }
  lat(z: number) { return this.origin.lat - z / DEG_M; }
}
/** Web Mercator in 0..1. */
export const mercX = (lon: number) => (lon + 180) / 360;
export const mercY = (lat: number) => 0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI);
export const unmercX = (x: number) => x * 360 - 180;
export const unmercY = (y: number) => (Math.atan(Math.sinh((0.5 - y) * 2 * Math.PI)) * 180) / Math.PI;
