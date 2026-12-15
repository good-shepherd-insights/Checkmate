// Paid extras: a customer's team creates these monitor types only once they are switched on
export const PaidMonitorTypes = ["hardware", "docker", "heartbeat"] as const;
export type PaidMonitorType = (typeof PaidMonitorTypes)[number];
export const isPaidMonitorType = (type: unknown): type is PaidMonitorType => (PaidMonitorTypes as readonly unknown[]).includes(type);

// What billing switches on per customer: the paid monitor types, and "agency" (manages other customers' sites)
export const CustomerFeatures = [...PaidMonitorTypes, "agency"] as const;
export type CustomerFeature = (typeof CustomerFeatures)[number];
