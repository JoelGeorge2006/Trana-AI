export interface ForemanProfile {
  id: string;
  name: string;
  zone_id: string;
}

export const SITE_MANAGER_NAME = "Ananya Sharma";

const ZONE_FOREMEN: Record<string, ForemanProfile> = {
  "zone-b": { id: "u-fm-b", name: "Rajesh Kumar", zone_id: "zone-b" },
  "zone-a": { id: "u-fm-a", name: "Suresh Verma", zone_id: "zone-a" },
  "zone-c": { id: "u-fm-c", name: "Amit Das", zone_id: "zone-c" },
  "zone-d": { id: "u-fm-d", name: "Vikram Singh", zone_id: "zone-d" },
};

export function foremanForZone(zoneId?: string): ForemanProfile {
  return (zoneId && ZONE_FOREMEN[zoneId]) || ZONE_FOREMEN["zone-b"];
}
