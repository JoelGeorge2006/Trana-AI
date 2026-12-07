export interface ForemanProfile {
  id: string;
  name: string;
  zone_id: string;
  /** Name in Devanagari, so Hindi text-to-speech says it naturally. */
  name_hi: string;
}

export const SITE_MANAGER_NAME = "Ananya Sharma";

const ZONE_FOREMEN: Record<string, ForemanProfile> = {
  "zone-b": { id: "u-fm-b", name: "Ramesh Kumar", zone_id: "zone-b", name_hi: "रमेश" },
  "zone-a": { id: "u-fm-a", name: "Suresh Verma", zone_id: "zone-a", name_hi: "सुरेश" },
  "zone-c": { id: "u-fm-c", name: "Amit Das", zone_id: "zone-c", name_hi: "अमित" },
  "zone-d": { id: "u-fm-d", name: "Vikram Singh", zone_id: "zone-d", name_hi: "विक्रम" },
};

export function foremanForZone(zoneId?: string): ForemanProfile {
  return (zoneId && ZONE_FOREMEN[zoneId]) || ZONE_FOREMEN["zone-b"];
}
