import "server-only";

export type Place = {
  id: string;
  name: string;
  /** Secondary line: locality, region, country. */
  context: string;
  lng: number;
  lat: number;
  kind: string;
};

export interface GeocodingProvider {
  search(q: string, opts?: { near?: { lng: number; lat: number }; limit?: number; lang?: string }): Promise<Place[]>;
  reverse(lng: number, lat: number, lang?: string): Promise<Place | null>;
}

type PhotonFeature = {
  geometry: { coordinates: [number, number] };
  properties: Record<string, string | undefined> & { osm_id?: number; osm_type?: string };
};

/** Photon (OSM-based, typo-tolerant autocomplete). Public instance in dev; self-host for production. */
class PhotonGeocoder implements GeocodingProvider {
  private cache = new Map<string, { at: number; value: unknown }>();
  constructor(
    private baseUrl: string,
    private userAgent: string,
  ) {}

  async search(q: string, opts: { near?: { lng: number; lat: number }; limit?: number; lang?: string } = {}) {
    const params = new URLSearchParams({ q, limit: String(opts.limit ?? 6) });
    if (opts.lang && ["en", "de", "fr", "it"].includes(opts.lang)) params.set("lang", opts.lang);
    if (opts.near) {
      params.set("lat", opts.near.lat.toFixed(3));
      params.set("lon", opts.near.lng.toFixed(3));
    }
    const data = await this.get<{ features: PhotonFeature[] }>(`/api?${params}`);
    return data.features.map(toPlace);
  }

  async reverse(lng: number, lat: number, lang?: string) {
    const params = new URLSearchParams({ lat: lat.toFixed(6), lon: lng.toFixed(6), limit: "1" });
    if (lang && ["en", "de", "fr", "it"].includes(lang)) params.set("lang", lang);
    const data = await this.get<{ features: PhotonFeature[] }>(`/reverse?${params}`);
    return data.features[0] ? toPlace(data.features[0]) : null;
  }

  private async get<T>(path: string): Promise<T> {
    const hit = this.cache.get(path);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.value as T;
    const res = await fetch(this.baseUrl + path, {
      headers: { "User-Agent": this.userAgent, Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Geocoder error ${res.status}`);
    const value = (await res.json()) as T;
    if (this.cache.size > 500) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(path, { at: Date.now(), value });
    return value;
  }
}

function toPlace(f: PhotonFeature): Place {
  const p = f.properties;
  const name = p.name ?? [p.street, p.housenumber].filter(Boolean).join(" ") ?? "Unnamed place";
  const context = [p.city ?? p.town ?? p.village ?? p.county, p.state, p.country]
    .filter((v, i, a) => v && v !== name && a.indexOf(v) === i)
    .join(", ");
  return {
    id: `${p.osm_type ?? "x"}${p.osm_id ?? `${f.geometry.coordinates.join(",")}`}`,
    name: name || "Unnamed place",
    context,
    lng: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1],
    kind: p.osm_value ?? p.type ?? "place",
  };
}

let instance: GeocodingProvider | undefined;
export function getGeocoder(): GeocodingProvider {
  instance ??= new PhotonGeocoder(
    process.env.PHOTON_URL ?? "https://photon.komoot.io",
    process.env.GEOCODER_USER_AGENT ?? "MotoRide/0.1 (self-hosted route planner)",
  );
  return instance;
}
