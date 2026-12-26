// Public demo evidence only. Values at and after gross are integer USD cents.
export type RevenueRow = [
  month: string,
  territory: string,
  lines: number,
  invoices: number,
  gross: number,
  returns: number,
  discounts: number,
  rebates: number,
  sales: number,
  finance: number,
  tax: number,
];
export interface WwiSummary {
  start: string;
  end: string;
  credits: number;
  rows: RevenueRow[];
  counts: Record<string, number>;
  checks: { name: string; actual: number; expected: number; unit: string; reference: boolean }[];
  transformHash: string;
  source: {
    archives: { name: string; url: string; sha256: string }[];
    tables: { source: string; table: string; rows: number; columns: string[]; origin: string }[];
  };
  tables: Record<
    string,
    {
      key: string;
      columns: Record<string, string>;
      relationships: Record<string, string>;
    }
  >;
  inputs: Record<string, string[]>;
}
