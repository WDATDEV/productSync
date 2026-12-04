/** Types for the ported streaming CSV reader (csv.js). */
export type CsvRow = Record<string, string>;

export function detectDelimiter(headerLine: string): string;
export function parseCsvLine(line: string, delimiter?: string): string[];
export function readCsvHeaders(filePath: string): Promise<string[]>;
export function readCsvRows(
  filePath: string,
  options?: {
    maxRows?: number;
    keepRow?: (row: CsvRow) => boolean;
    onRow?: (row: CsvRow) => void;
    stopWhen?: (state: { row: CsvRow; rows?: CsvRow[]; scanned: number; cols: string[] }) => boolean;
  },
): Promise<{ cols: string[] | null; rows: CsvRow[]; scanned: number }>;
