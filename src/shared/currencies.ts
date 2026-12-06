// ISO 4217 reference data (subset of commonly used currencies).
// minorUnits drives rounding of every persisted amount (INV-03).
// The same list seeds the `currency` table.

export type CurrencyInfo = {
  code: string;
  name: string;
  minorUnits: number;
  symbol: string;
};

export const CURRENCIES: readonly CurrencyInfo[] = [
  { code: "AED", name: "UAE Dirham", minorUnits: 2, symbol: "د.إ" },
  { code: "ARS", name: "Argentine Peso", minorUnits: 2, symbol: "$" },
  { code: "AUD", name: "Australian Dollar", minorUnits: 2, symbol: "A$" },
  { code: "BDT", name: "Bangladeshi Taka", minorUnits: 2, symbol: "৳" },
  { code: "BHD", name: "Bahraini Dinar", minorUnits: 3, symbol: "BD" },
  { code: "BRL", name: "Brazilian Real", minorUnits: 2, symbol: "R$" },
  { code: "CAD", name: "Canadian Dollar", minorUnits: 2, symbol: "CA$" },
  { code: "CHF", name: "Swiss Franc", minorUnits: 2, symbol: "CHF" },
  { code: "CLP", name: "Chilean Peso", minorUnits: 0, symbol: "$" },
  { code: "CNY", name: "Chinese Yuan", minorUnits: 2, symbol: "¥" },
  { code: "COP", name: "Colombian Peso", minorUnits: 2, symbol: "$" },
  { code: "CZK", name: "Czech Koruna", minorUnits: 2, symbol: "Kč" },
  { code: "DKK", name: "Danish Krone", minorUnits: 2, symbol: "kr" },
  { code: "EGP", name: "Egyptian Pound", minorUnits: 2, symbol: "E£" },
  { code: "EUR", name: "Euro", minorUnits: 2, symbol: "€" },
  { code: "GBP", name: "Pound Sterling", minorUnits: 2, symbol: "£" },
  { code: "HKD", name: "Hong Kong Dollar", minorUnits: 2, symbol: "HK$" },
  { code: "HUF", name: "Hungarian Forint", minorUnits: 2, symbol: "Ft" },
  { code: "IDR", name: "Indonesian Rupiah", minorUnits: 2, symbol: "Rp" },
  { code: "ILS", name: "Israeli New Shekel", minorUnits: 2, symbol: "₪" },
  { code: "INR", name: "Indian Rupee", minorUnits: 2, symbol: "₹" },
  { code: "JOD", name: "Jordanian Dinar", minorUnits: 3, symbol: "JD" },
  { code: "JPY", name: "Japanese Yen", minorUnits: 0, symbol: "¥" },
  { code: "KES", name: "Kenyan Shilling", minorUnits: 2, symbol: "KSh" },
  { code: "KRW", name: "South Korean Won", minorUnits: 0, symbol: "₩" },
  { code: "KWD", name: "Kuwaiti Dinar", minorUnits: 3, symbol: "KD" },
  { code: "LKR", name: "Sri Lankan Rupee", minorUnits: 2, symbol: "Rs" },
  { code: "MAD", name: "Moroccan Dirham", minorUnits: 2, symbol: "MAD" },
  { code: "MXN", name: "Mexican Peso", minorUnits: 2, symbol: "MX$" },
  { code: "MYR", name: "Malaysian Ringgit", minorUnits: 2, symbol: "RM" },
  { code: "NGN", name: "Nigerian Naira", minorUnits: 2, symbol: "₦" },
  { code: "NOK", name: "Norwegian Krone", minorUnits: 2, symbol: "kr" },
  { code: "NZD", name: "New Zealand Dollar", minorUnits: 2, symbol: "NZ$" },
  { code: "OMR", name: "Omani Rial", minorUnits: 3, symbol: "OMR" },
  { code: "PHP", name: "Philippine Peso", minorUnits: 2, symbol: "₱" },
  { code: "PKR", name: "Pakistani Rupee", minorUnits: 2, symbol: "Rs" },
  { code: "PLN", name: "Polish Złoty", minorUnits: 2, symbol: "zł" },
  { code: "QAR", name: "Qatari Riyal", minorUnits: 2, symbol: "QR" },
  { code: "RON", name: "Romanian Leu", minorUnits: 2, symbol: "lei" },
  { code: "SAR", name: "Saudi Riyal", minorUnits: 2, symbol: "SR" },
  { code: "SEK", name: "Swedish Krona", minorUnits: 2, symbol: "kr" },
  { code: "SGD", name: "Singapore Dollar", minorUnits: 2, symbol: "S$" },
  { code: "THB", name: "Thai Baht", minorUnits: 2, symbol: "฿" },
  { code: "TND", name: "Tunisian Dinar", minorUnits: 3, symbol: "DT" },
  { code: "TRY", name: "Turkish Lira", minorUnits: 2, symbol: "₺" },
  { code: "TWD", name: "New Taiwan Dollar", minorUnits: 2, symbol: "NT$" },
  { code: "UAH", name: "Ukrainian Hryvnia", minorUnits: 2, symbol: "₴" },
  { code: "USD", name: "US Dollar", minorUnits: 2, symbol: "$" },
  { code: "VND", name: "Vietnamese Đồng", minorUnits: 0, symbol: "₫" },
  { code: "ZAR", name: "South African Rand", minorUnits: 2, symbol: "R" },
];

const BY_CODE = new Map(CURRENCIES.map((c) => [c.code, c]));

export function getCurrency(code: string): CurrencyInfo {
  const currency = BY_CODE.get(code);
  if (!currency) {
    throw new Error(`Unsupported currency: ${code}`);
  }
  return currency;
}

export function isSupportedCurrency(code: string): boolean {
  return BY_CODE.has(code);
}
