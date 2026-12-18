// Bank exports and store exports name their columns differently.
// We match by a list of common names, case- and spacing-insensitive.

const norm = (s: string) => s.toLowerCase().replace(/[\s_\-.]/g, "");

export function findColumn(headers: string[], candidates: string[]): string | undefined {
  const wanted = candidates.map(norm);
  return headers.find((h) => wanted.includes(norm(h)));
}

export const TRANSACTION_COLUMNS = {
  date: ["date", "transaction date", "posted date", "post date", "posting date"],
  merchant: ["merchant", "description", "name", "payee", "details", "memo"],
  amount: ["amount", "transaction amount", "charge", "debit", "debit amount", "withdrawal", "withdrawals"],
  /** Used only when the file splits money out and money in into two columns. */
  debit: ["debit", "debit amount", "withdrawal", "withdrawals", "money out"],
  credit: ["credit", "credit amount", "deposit", "deposits", "money in"],
  type: ["type", "transaction type", "dr/cr", "debit/credit", "cr/dr"],
  currency: ["currency", "ccy"],
  country: ["country", "merchant country", "location"],
} as const;

export const ORDER_COLUMNS = {
  orderId: ["order id", "order", "order number", "id"],
  date: ["date", "order date", "created at", "created"],
  customer: ["customer", "customer email", "email", "customer id", "buyer"],
  amount: ["amount", "total", "order total", "price"],
  billingCountry: ["billing country", "bill country"],
  shippingCountry: ["shipping country", "ship country", "country"],
  status: ["status", "financial status", "order status"],
  newDevice: ["new device", "device new", "is new device"],
  newCustomer: ["new customer", "first order", "is new customer"],
} as const;

/** Guess the file type from its headers: orders have an order id or a customer column. */
export function guessKind(headers: string[]): "transactions" | "orders" {
  // A bare "ID" column is common in bank exports too, so it doesn't count here.
  const orderIdNames = ORDER_COLUMNS.orderId.filter((c) => c !== "id");
  if (findColumn(headers, [...orderIdNames]) || findColumn(headers, [...ORDER_COLUMNS.customer])) {
    return "orders";
  }
  return "transactions";
}

export function isYes(v: string | undefined): boolean {
  return /^(y|yes|true|1)$/i.test((v ?? "").trim());
}

// ---------- countries ----------

const COUNTRY_ALIASES: Record<string, string> = {
  us: "us", usa: "us", "u.s.": "us", "u.s.a.": "us", "united states": "us", "united states of america": "us", america: "us",
  gb: "gb", uk: "gb", "u.k.": "gb", "united kingdom": "gb", "great britain": "gb", england: "gb",
  ca: "ca", can: "ca", canada: "ca",
  mx: "mx", mex: "mx", mexico: "mx",
  cn: "cn", chn: "cn", china: "cn",
  de: "de", deu: "de", germany: "de",
  fr: "fr", fra: "fr", france: "fr",
  jp: "jp", jpn: "jp", japan: "jp",
  in: "in", ind: "in", india: "in",
  ng: "ng", nga: "ng", nigeria: "ng",
  br: "br", bra: "br", brazil: "br",
  au: "au", aus: "au", australia: "au",
};

const US_STATES = new Set(
  ("al ak az ar ca co ct de dc fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa " +
    "ri sc sd tn tx ut vt va wa wv wi wy pr").split(" "),
);

/**
 * A comparable country code for a country cell: "United States", "USA" and "US" all become "us".
 * Unknown names are returned lower-cased, so two spellings of the same unknown country still match.
 */
export function normalizeCountry(raw: string): string {
  const s = raw.trim().toLowerCase().replace(/\s+/g, " ");
  return COUNTRY_ALIASES[s] ?? s;
}

/**
 * True when a statement's location cell points to the US: empty, a US country name,
 * a two-letter state like "CA", or a city and state like "Los Angeles, CA" or "Seattle WA".
 * Note: "CA" alone is read as California, which is what card statements usually mean.
 */
export function isUsLocation(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  if (s === "") return true;
  if (normalizeCountry(s) === "us") return true;
  if (US_STATES.has(s)) return true;
  const words = s.split(/[,\s]+/).filter(Boolean);
  const tail = words[words.length - 1] ?? "";
  return words.length >= 2 && (US_STATES.has(tail) || normalizeCountry(tail) === "us");
}
