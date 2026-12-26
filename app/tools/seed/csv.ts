/** 极简 CSV 解析（表头驱动、支持引号包裹、大小写不敏感）；不引第三方依赖。 */
export function parseCsv(text: string): Record<string, string>[] {
  const rows = splitRows(text.replace(/^\uFEFF/, ''));
  if (rows.length === 0) return [];
  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const out: Record<string, string>[] = [];
  for (const row of rows.slice(1)) {
    if (row.every((cell) => cell.trim() === '')) continue;
    const record: Record<string, string> = {};
    header.forEach((key, i) => {
      record[key] = (row[i] ?? '').trim();
    });
    out.push(record);
  }
  return out;
}

function splitRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] as string;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** 数字列：空串 = null（未知），绝不落 0 */
export function num(value: string | undefined): number | null {
  if (value === undefined || value === '') return null;
  const cleaned = value.replace(/,/g, '.').trim();
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}
