import zlib from 'zlib';

export type RetailDeptKey = 'recreational' | 'accessories_health';

export interface ParsedBulkProductRow {
  rowNumber: number;
  sku: string;
  name: string;
  category: string;
  quantityOnHand: number;
  reorderThreshold: number;
  unitPriceNgn: number;
  unitCostNgn: number;
  batchNumber: string;
  expiryDate: string | null;
  dosageOrUsage: string;
  requiresOtcAcknowledgement: boolean;
  branchCode: string;
}

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 5 * 1024 * 1024;
const MAX_PARSED_ROWS = 500;

function escapeXml(val: unknown): string {
  const str = String(val ?? '');
  const guarded = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return guarded
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function buildWorksheetXml(
  sheetName: string,
  headers: string[],
  colWidths: number[],
  rows: Array<Array<string | number>>
): string {
  const colsXml = colWidths
    .map((w) => `      <Column ss:AutoFitWidth="0" ss:Width="${w}"/>`)
    .join('\n');

  const headerCells = headers
    .map(
      (h) =>
        `        <Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`
    )
    .join('\n');

  const dataRows = rows
    .map((row) => {
      const cells = row
        .map((cell) => {
          if (typeof cell === 'number' && Number.isFinite(cell)) {
            return `        <Cell ss:StyleID="NumCell"><Data ss:Type="Number">${cell}</Data></Cell>`;
          }
          return `        <Cell ss:StyleID="TextCell"><Data ss:Type="String">${escapeXml(cell)}</Data></Cell>`;
        })
        .join('\n');
      return `      <Row>\n${cells}\n      </Row>`;
    })
    .join('\n');

  return `  <Worksheet ss:Name="${escapeXml(sheetName)}">
    <Table>
${colsXml}
      <Row ss:Height="24">
${headerCells}
      </Row>
${dataRows}
    </Table>
  </Worksheet>`;
}

export function generateDepartmentXlsWorkbook(
  mode: RetailDeptKey | 'combined',
  defaultBranchCode: string,
  recreationalCategories: string[],
  accessoriesCategories: string[]
): string {
  const recHeaders = [
    'SKU',
    'Product Name',
    'Category',
    'Opening Stock',
    'Reorder Level',
    'Selling Price (NGN)',
    'Unit Cost (NGN)',
    'Batch Number',
    'Expiry Date (YYYY-MM-DD)',
    'Serving or Prep Note',
    'Branch Code',
  ];
  const recWidths = [100, 210, 140, 90, 90, 115, 105, 110, 130, 210, 90];
  const recRows: Array<Array<string | number>> = [
    [
      'REC-BLK-101',
      'Zobo Ginger Recovery Drink 500ml',
      recreationalCategories[0] || 'Drinks',
      30,
      8,
      2500,
      1200,
      'LOT-BAR-2026A',
      '2027-06-30',
      'Serve ice cold with fresh mint',
      defaultBranchCode,
    ],
    [
      'REC-BLK-102',
      'Coconut Electrolyte Hydration 600ml',
      recreationalCategories[0] || 'Drinks',
      24,
      6,
      3200,
      1650,
      'LOT-BAR-2026B',
      '2027-08-15',
      'Natural potassium hydration',
      defaultBranchCode,
    ],
    [
      'REC-BLK-103',
      'Peanut Butter Banana Whey Shake',
      recreationalCategories[1] || 'Smoothies & Shakes',
      18,
      5,
      5500,
      2900,
      'LOT-SHK-2026C',
      '',
      'Blend to order · 32g protein',
      defaultBranchCode,
    ],
    [
      'REC-BLK-104',
      'Roasted Plantain & Almond Energy Pack',
      recreationalCategories[2] || 'Snacks',
      40,
      10,
      2200,
      1100,
      'LOT-SNK-2026D',
      '2027-05-01',
      'High-fiber pre-workout snack',
      defaultBranchCode,
    ],
    [
      'REC-BLK-105',
      'Greek Yogurt Granola Parfait Cup',
      recreationalCategories[2] || 'Snacks',
      16,
      6,
      3800,
      1950,
      'LOT-SNK-2026E',
      '2027-03-20',
      'Keep refrigerated at 4C',
      defaultBranchCode,
    ],
    [
      'REC-BLK-106',
      'VIP Hydro-Massage Lounge Pass (30m)',
      recreationalCategories[3] || 'Recreational Lounge',
      50,
      10,
      7500,
      1500,
      'PASS-2026',
      '',
      'Includes chilled towel & herbal tea',
      defaultBranchCode,
    ],
  ];

  const hltHeaders = [
    'SKU',
    'Product Name',
    'Category',
    'Opening Stock',
    'Reorder Level',
    'Selling Price (NGN)',
    'Unit Cost (NGN)',
    'Batch Number',
    'Expiry Date (YYYY-MM-DD)',
    'Dosage or Usage Guidance',
    'OTC Required (Yes/No)',
    'Branch Code',
  ];
  const hltWidths = [100, 220, 170, 90, 90, 115, 105, 110, 130, 230, 120, 90];
  const hltRows: Array<Array<string | number>> = [
    [
      'ACC-BLK-201',
      'Padded Leather Lifting Straps (Pair)',
      accessoriesCategories[0] || 'Gym Accessories',
      22,
      6,
      12500,
      6800,
      'GEAR-2026-01',
      '',
      'Wrap securely around barbell for heavy pulls',
      'No',
      defaultBranchCode,
    ],
    [
      'ACC-BLK-202',
      'Anti-Slip Neoprene Wrist Wraps',
      accessoriesCategories[0] || 'Gym Accessories',
      18,
      5,
      9500,
      4900,
      'GEAR-2026-02',
      '',
      'Thumb loop stabilized press support',
      'No',
      defaultBranchCode,
    ],
    [
      'ACC-BLK-203',
      'BPA-Free 1L Gym Shaker Bottle',
      accessoriesCategories[0] || 'Gym Accessories',
      35,
      10,
      6500,
      3100,
      'GEAR-2026-03',
      '',
      'Stainless steel whisk ball included',
      'No',
      defaultBranchCode,
    ],
    [
      'HLT-BLK-204',
      'Creatine Monohydrate Micronized 300g',
      accessoriesCategories[1] || 'Sports Supplements',
      15,
      5,
      24000,
      14500,
      'SUP-2026-04',
      '2028-02-28',
      'Mix 5g daily with water or post-workout shake',
      'Yes',
      defaultBranchCode,
    ],
    [
      'HLT-BLK-205',
      'Cooling Menthol Muscle Relief Spray',
      accessoriesCategories[2] || 'Health & Recovery Drugs (OTC)',
      20,
      6,
      8500,
      4600,
      'OTC-2026-05',
      '2027-11-30',
      'External topical use only; spray 2-3x daily on sore joints',
      'Yes',
      defaultBranchCode,
    ],
    [
      'HLT-BLK-206',
      'Athletic Kinesiology Tape Roll 5m',
      accessoriesCategories[3] || 'First Aid & Care',
      28,
      8,
      5200,
      2400,
      'FAD-2026-06',
      '2028-06-30',
      'Apply to clean dry skin 30 mins before training',
      'No',
      defaultBranchCode,
    ],
  ];

  const sheets: string[] = [];
  if (mode === 'recreational' || mode === 'combined') {
    sheets.push(buildWorksheetXml('Drinks_and_Snacks', recHeaders, recWidths, recRows));
  }
  if (mode === 'accessories_health' || mode === 'combined') {
    sheets.push(buildWorksheetXml('Accessories_and_Health', hltHeaders, hltWidths, hltRows));
  }

  const instructionsRows: Array<Array<string | number>> = [
    ['1. File Format', 'Keep as .xls (Excel XML), .xlsx, or .csv when saving from Excel / Google Sheets.'],
    ['2. SKU Column', 'Leave SKU blank to auto-generate one, or reuse an existing SKU with "Update existing SKUs" enabled to restock/reprice.'],
    ['3. Categories', 'Any new Category name entered in the sheet is automatically created for that department upon upload.'],
    ['4. Expiry Dates', 'Use YYYY-MM-DD format (e.g. 2027-12-31) for perishable drinks, snacks, supplements, or OTC health items.'],
    ['5. Branch Code', `Defaults to your selected branch (${defaultBranchCode}) if left blank.`],
    ['6. Maximum Rows', `Up to ${MAX_PARSED_ROWS} items per bulk upload file.`],
  ];
  sheets.push(
    buildWorksheetXml('Instructions', ['Guide', 'Details'], [150, 520], instructionsRows)
  );

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
  <Styles>
    <Style ss:ID="Default" ss:Name="Normal">
      <Alignment ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#0F172A"/>
    </Style>
    <Style ss:ID="Header">
      <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#0A2259" ss:Pattern="Solid"/>
    </Style>
    <Style ss:ID="TextCell">
      <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="NumCell">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <NumberFormat ss:Format="#,##0"/>
    </Style>
  </Styles>
${sheets.join('\n')}
</Workbook>
`;
}

// ============================================================================
// SAFE MULTI-FORMAT SPREADSHEET PARSER (.xls XML, HTML .xls, .xlsx ZIP, .csv)
// ============================================================================

function parseSpreadsheetMlRows(
  xml: string,
  preferredDept?: RetailDeptKey
): string[][] {
  const worksheetRegex = /<Worksheet\b([^>]*)>([\s\S]*?)<\/Worksheet>/gi;
  const worksheets: Array<{ name: string; body: string }> = [];
  let wsMatch: RegExpExecArray | null;
  while ((wsMatch = worksheetRegex.exec(xml)) !== null) {
    const attrStr = wsMatch[1] || '';
    const nameMatch = /ss:Name="([^"]+)"/i.exec(attrStr) || /Name="([^"]+)"/i.exec(attrStr);
    const name = decodeXmlEntities(nameMatch ? nameMatch[1] : `Sheet${worksheets.length + 1}`);
    worksheets.push({ name, body: wsMatch[2] || '' });
  }

  let selectedBody = xml;
  if (worksheets.length > 0) {
    const nonInstruction = worksheets.filter((w) => !/instruction|guide|readme/i.test(w.name));
    const pool = nonInstruction.length > 0 ? nonInstruction : worksheets;
    if (preferredDept === 'recreational') {
      const match = pool.find((w) => /drink|snack|recreat|bar|lounge/i.test(w.name));
      selectedBody = (match ?? pool[0]).body;
    } else if (preferredDept === 'accessories_health') {
      const match = pool.find((w) => /accessor|health|drug|supplem|otc|gear/i.test(w.name));
      selectedBody = (match ?? pool[0]).body;
    } else {
      selectedBody = pool[0].body;
    }
  }

  const rows: string[][] = [];
  const rowRegex = /<Row\b[^>]*>([\s\S]*?)<\/Row>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(selectedBody)) !== null) {
    if (rows.length > MAX_PARSED_ROWS + 5) break;
    const rowBody = rowMatch[1] || '';
    const cells: string[] = [];
    let colCursor = 0;
    const cellRegex = /<Cell\b([^>]*)(?:\/>|>([\s\S]*?)<\/Cell>)/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = cellMatch[1] || '';
      const inner = cellMatch[2] || '';
      const idxMatch = /ss:Index="(\d+)"/i.exec(attrs);
      if (idxMatch) {
        const targetIdx = Math.max(0, parseInt(idxMatch[1], 10) - 1);
        while (colCursor < targetIdx) {
          cells.push('');
          colCursor++;
        }
      }
      const dataMatch = /<Data\b[^>]*>([\s\S]*?)<\/Data>/i.exec(inner);
      const val = dataMatch ? decodeXmlEntities(dataMatch[1]).trim() : '';
      cells.push(val);
      colCursor++;
    }
    if (cells.some((c) => c !== '')) {
      rows.push(cells);
    }
  }
  return rows;
}

function parseHtmlTableRows(html: string): string[][] {
  const rows: string[][] = [];
  const trRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(html)) !== null) {
    if (rows.length > MAX_PARSED_ROWS + 5) break;
    const cells: string[] = [];
    const tdRegex = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let tdMatch: RegExpExecArray | null;
    while ((tdMatch = tdRegex.exec(trMatch[1] || '')) !== null) {
      const stripped = decodeXmlEntities((tdMatch[1] || '').replace(/<[^>]+>/g, '')).trim();
      cells.push(stripped);
    }
    if (cells.some((c) => c !== '')) {
      rows.push(cells);
    }
  }
  return rows;
}

function parseDelimitedRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/)[0] || '';
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter =
    tabCount > commaCount && tabCount >= semiCount
      ? '\t'
      : semiCount > commaCount
        ? ';'
        : ',';

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(field.trim());
      if (currentRow.some((c) => c !== '')) rows.push(currentRow);
      currentRow = [];
      field = '';
      i++;
      if (rows.length > MAX_PARSED_ROWS + 5) break;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(field.trim());
      if (currentRow.some((c) => c !== '')) rows.push(currentRow);
      currentRow = [];
      field = '';
      if (rows.length > MAX_PARSED_ROWS + 5) break;
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || currentRow.length > 0) {
    currentRow.push(field.trim());
    if (currentRow.some((c) => c !== '')) rows.push(currentRow);
  }
  return rows;
}

function extractZipEntries(buf: Buffer): Map<string, string> {
  const entries = new Map<string, string>();
  let totalDecompressed = 0;

  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid .xlsx archive structure.');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries && cursor + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(cursor) !== 0x02014b50) break;
    const method = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);
    const name = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    const isWanted =
      name === 'xl/workbook.xml' ||
      name === 'xl/sharedStrings.xml' ||
      /^xl\/worksheets\/sheet\d+\.xml$/i.test(name);
    if (!isWanted) continue;

    if (uncompressedSize > MAX_UNCOMPRESSED_BYTES || totalDecompressed + uncompressedSize > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('Spreadsheet file exceeds maximum safe uncompressed size (5 MB).');
    }

    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      continue;
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = buf.subarray(dataStart, dataStart + compressedSize);

    let inflated: Buffer;
    if (method === 0) {
      inflated = rawSlice;
    } else if (method === 8) {
      inflated = zlib.inflateRawSync(rawSlice, { maxOutputLength: MAX_UNCOMPRESSED_BYTES });
    } else {
      continue;
    }
    totalDecompressed += inflated.length;
    entries.set(name, inflated.toString('utf8'));
  }

  return entries;
}

function colLettersToIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseXlsxRows(buf: Buffer, preferredDept?: RetailDeptKey): string[][] {
  const entries = extractZipEntries(buf);

  // Shared strings table
  const sharedStrings: string[] = [];
  const ssXml = entries.get('xl/sharedStrings.xml') || '';
  if (ssXml) {
    const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
    let siMatch: RegExpExecArray | null;
    while ((siMatch = siRegex.exec(ssXml)) !== null) {
      const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
      let combined = '';
      let tMatch: RegExpExecArray | null;
      while ((tMatch = tRegex.exec(siMatch[1] || '')) !== null) {
        combined += decodeXmlEntities(tMatch[1] || '');
      }
      sharedStrings.push(combined.trim());
    }
  }

  // Pick worksheet matching preferredDept if workbook.xml lists sheet names
  let targetSheetKey = 'xl/worksheets/sheet1.xml';
  const wbXml = entries.get('xl/workbook.xml') || '';
  if (wbXml) {
    const sheets: Array<{ name: string; index: number }> = [];
    const shRegex = /<sheet\b([^>]*)\/?>/gi;
    let shMatch: RegExpExecArray | null;
    let idx = 1;
    while ((shMatch = shRegex.exec(wbXml)) !== null) {
      const nameM = /name="([^"]+)"/i.exec(shMatch[1] || '');
      sheets.push({ name: decodeXmlEntities(nameM ? nameM[1] : `Sheet${idx}`), index: idx });
      idx++;
    }
    const nonGuide = sheets.filter((s) => !/instruction|guide|readme/i.test(s.name));
    const pool = nonGuide.length > 0 ? nonGuide : sheets;
    let picked = pool[0];
    if (preferredDept === 'recreational') {
      picked = pool.find((s) => /drink|snack|recreat|bar|lounge/i.test(s.name)) ?? picked;
    } else if (preferredDept === 'accessories_health') {
      picked = pool.find((s) => /accessor|health|drug|supplem|otc|gear/i.test(s.name)) ?? picked;
    }
    if (picked && entries.has(`xl/worksheets/sheet${picked.index}.xml`)) {
      targetSheetKey = `xl/worksheets/sheet${picked.index}.xml`;
    }
  }

  const sheetXml =
    entries.get(targetSheetKey) ||
    Array.from(entries.entries()).find(([k]) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))?.[1] ||
    '';

  if (!sheetXml) {
    throw new Error('No worksheet data found in the uploaded .xlsx file.');
  }

  const rows: string[][] = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    if (rows.length > MAX_PARSED_ROWS + 5) break;
    const cells: string[] = [];
    const cRegex = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/gi;
    let cMatch: RegExpExecArray | null;
    while ((cMatch = cRegex.exec(rowMatch[1] || '')) !== null) {
      const attrs = cMatch[1] || '';
      const inner = cMatch[2] || '';
      const refM = /r="([A-Z]+)\d+"/i.exec(attrs);
      const colIdx = refM ? colLettersToIndex(refM[1].toUpperCase()) : cells.length;
      while (cells.length < colIdx) cells.push('');

      const typeM = /t="([^"]+)"/i.exec(attrs);
      const cellType = typeM ? typeM[1] : '';
      let val = '';
      if (cellType === 'inlineStr') {
        const tM = /<t\b[^>]*>([\s\S]*?)<\/t>/i.exec(inner);
        val = tM ? decodeXmlEntities(tM[1]).trim() : '';
      } else {
        const vM = /<v\b[^>]*>([\s\S]*?)<\/v>/i.exec(inner);
        const rawV = vM ? decodeXmlEntities(vM[1]).trim() : '';
        if (cellType === 's') {
          const sIdx = parseInt(rawV, 10);
          val = Number.isFinite(sIdx) && sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : '';
        } else {
          val = rawV;
        }
      }
      cells[colIdx] = val;
    }
    if (cells.some((c) => c !== '')) {
      rows.push(cells);
    }
  }

  return rows;
}

function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseNumberCell(raw: string, fallback = 0): number {
  const cleaned = raw.replace(/[₦$,\s]/g, '');
  if (!cleaned) return fallback;
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : fallback;
}

function parseDateCell(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  // Handle Excel serial date numbers (e.g. 46500)
  if (/^\d{5}$/.test(trimmed)) {
    const serial = parseInt(trimmed, 10);
    if (serial > 30000 && serial < 70000) {
      const utcMs = (serial - 25569) * 86400 * 1000;
      return new Date(utcMs).toISOString().slice(0, 10);
    }
  }
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (slash) {
    const d = slash[1].padStart(2, '0');
    const m = slash[2].padStart(2, '0');
    return `${slash[3]}-${m}-${d}`;
  }
  return null;
}

export function parseUploadedSpreadsheet(
  buffer: Buffer,
  fileName: string,
  preferredDept: RetailDeptKey,
  defaultCategory: string
): { rows: ParsedBulkProductRow[]; warnings: string[] } {
  if (!buffer || buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Uploaded file exceeds the 2 MB maximum size limit.');
  }

  let matrix: string[][];
  // Check ZIP (.xlsx) signature PK\x03\x04
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    matrix = parseXlsxRows(buffer, preferredDept);
  } else if (
    buffer.length >= 4 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0
  ) {
    throw new Error(
      'Legacy binary Excel 97-2003 (.xls) detected. Please download our .xls template or re-save the workbook as XML Spreadsheet 2003 (.xls), Excel Workbook (.xlsx), or CSV (.csv).'
    );
  } else {
    const text = buffer.toString('utf8');
    if (/<Workbook\b/i.test(text) || /<Worksheet\b/i.test(text)) {
      matrix = parseSpreadsheetMlRows(text, preferredDept);
    } else if (/<table\b/i.test(text) && /<tr\b/i.test(text)) {
      matrix = parseHtmlTableRows(text);
    } else {
      matrix = parseDelimitedRows(text);
    }
  }

  if (matrix.length < 2) {
    throw new Error(
      `No product rows detected in '${fileName}'. Ensure row 1 contains column headers and row 2+ contains products.`
    );
  }

  const headers = matrix[0].map(normalizeHeader);
  const findCol = (aliases: string[]) =>
    headers.findIndex((h) => aliases.some((a) => h === a || h.includes(a)));

  const colName = findCol(['product name', 'item name', 'name', 'product', 'item', 'title']);
  const colSku = findCol(['sku', 'item code', 'product code', 'code']);
  const colCat = findCol(['category', 'cat', 'group', 'type']);
  const colQty = findCol(['opening stock', 'quantity on hand', 'quantity', 'stock', 'qty']);
  const colReorder = findCol(['reorder level', 'reorder threshold', 'reorder', 'min stock', 'threshold']);
  const colPrice = findCol(['selling price', 'unit price', 'price ngn', 'price']);
  const colCost = findCol(['unit cost', 'cost price', 'cost ngn', 'cost']);
  const colBatch = findCol(['batch number', 'batch', 'lot number', 'lot']);
  const colExpiry = findCol(['expiry date', 'expiry', 'exp date', 'expiration']);
  const colDosage = findCol(['dosage', 'serving', 'prep note', 'usage', 'guidance', 'notes', 'note']);
  const colOtc = findCol(['otc required', 'requires otc', 'otc']);
  const colBranch = findCol(['branch code', 'branch', 'location code', 'location']);

  if (colName < 0) {
    throw new Error(
      'Could not find a "Product Name" column in the spreadsheet header row. Download the .xls template to verify column names.'
    );
  }

  const rows: ParsedBulkProductRow[] = [];
  const warnings: string[] = [];

  for (let i = 1; i < matrix.length; i++) {
    if (rows.length >= MAX_PARSED_ROWS) {
      warnings.push(`Stopped after ${MAX_PARSED_ROWS} rows (maximum per upload).`);
      break;
    }
    const r = matrix[i];
    const name = (r[colName] ?? '').trim();
    if (!name) {
      warnings.push(`Row ${i + 1}: Skipped because Product Name is blank.`);
      continue;
    }

    const rawPrice = colPrice >= 0 ? r[colPrice] ?? '' : '';
    const unitPriceNgn = parseNumberCell(rawPrice, 0);
    const rawCost = colCost >= 0 ? r[colCost] ?? '' : '';
    const unitCostNgn = rawCost
      ? parseNumberCell(rawCost, Math.round(unitPriceNgn * 0.55))
      : Math.round(unitPriceNgn * 0.55);

    const otcRaw = (colOtc >= 0 ? r[colOtc] ?? '' : '').trim().toLowerCase();
    const requiresOtc =
      otcRaw === 'yes' || otcRaw === 'true' || otcRaw === '1' || otcRaw === 'y';

    const expiryRaw = colExpiry >= 0 ? r[colExpiry] ?? '' : '';
    const expiryDate = parseDateCell(expiryRaw);
    if (expiryRaw.trim() && !expiryDate) {
      warnings.push(`Row ${i + 1} (${name}): Unrecognized expiry date '${expiryRaw}' — left blank.`);
    }

    rows.push({
      rowNumber: i + 1,
      sku: (colSku >= 0 ? r[colSku] ?? '' : '').trim().toUpperCase().slice(0, 48),
      name: name.slice(0, 140),
      category: ((colCat >= 0 ? r[colCat] ?? '' : '').trim() || defaultCategory).slice(0, 60),
      quantityOnHand: Math.min(100000, parseNumberCell(colQty >= 0 ? r[colQty] ?? '' : '', 0)),
      reorderThreshold: Math.min(10000, parseNumberCell(colReorder >= 0 ? r[colReorder] ?? '' : '', 5)),
      unitPriceNgn,
      unitCostNgn,
      batchNumber: (colBatch >= 0 ? r[colBatch] ?? '' : '').trim().toUpperCase().slice(0, 60),
      expiryDate,
      dosageOrUsage: (colDosage >= 0 ? r[colDosage] ?? '' : '').trim().slice(0, 260),
      requiresOtcAcknowledgement: requiresOtc,
      branchCode: (colBranch >= 0 ? r[colBranch] ?? '' : '').trim().toUpperCase(),
    });
  }

  return { rows, warnings };
}
