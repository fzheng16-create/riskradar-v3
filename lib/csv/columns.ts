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
  amount: ["amount", "debit", "charge", "transaction amount"],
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
  if (findColumn(headers, [...ORDER_COLUMNS.orderId]) || findColumn(headers, [...ORDER_COLUMNS.customer])) {
    return "orders";
  }
  return "transactions";
}

export function isYes(v: string | undefined): boolean {
  return /^(y|yes|true|1)$/i.test((v ?? "").trim());
}
