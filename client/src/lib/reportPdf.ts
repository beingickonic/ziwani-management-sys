import {
  CURRENCY_LABEL,
  MINOR_UNITS_PER_SHILLING,
  type ReportColumnDef,
  type ReportMetricFormat,
  type ReportResponse,
  type ReportSlug,
  type ReportSummaryMetric,
} from '@ziwani/shared';
import { formatDate, formatNumber } from './format';

export interface ExportReportPdfOptions {
  report: ReportResponse;
  compare: boolean;
  generatedBy: string;
  chartSvg?: SVGSVGElement | null;
}

const PAGE_MARGIN = 14;
const FOOTER_SAFE_BOTTOM = 18;
const PINE_RGB: [number, number, number] = [31, 77, 58];
const INK_RGB: [number, number, number] = [24, 26, 24];
const MUTED_RGB: [number, number, number] = [95, 109, 102];
const BORDER_RGB: [number, number, number] = [216, 214, 204];
const SUBTLE_BG_RGB: [number, number, number] = [244, 243, 238];

/** Format integer minor units with always two decimals, e.g. "KSh 1,234.00" or "-KSh 10.50". */
export function formatKshTwoDecimals(minorUnits: number): string {
  if (!Number.isSafeInteger(minorUnits)) {
    throw new RangeError('Money must be an integer number of minor units');
  }
  const negative = minorUnits < 0;
  const abs = Math.abs(minorUnits);
  const shillings = Math.trunc(abs / MINOR_UNITS_PER_SHILLING);
  const cents = abs % MINOR_UNITS_PER_SHILLING;
  const whole = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 0 }).format(shillings);
  const fraction = String(cents).padStart(2, '0');
  return `${negative ? '-' : ''}${CURRENCY_LABEL} ${whole}.${fraction}`;
}

export function buildPdfFilename(slug: ReportSlug, from: string, to: string): string {
  return `ziwani-${slug}-${from}-to-${to}.pdf`;
}

/** Combine notes and limitations, deduplicating identical lines (trimmed, case-insensitive). */
export function deduplicateNotes(
  notes: readonly string[],
  limitations: readonly string[] = [],
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of [...notes, ...limitations]) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

function formatGeneratedAtNairobi(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  try {
    return `${new Intl.DateTimeFormat('en-KE', {
      timeZone: 'Africa/Nairobi',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(dt)} EAT`;
  } catch {
    return iso;
  }
}

function formatMetricValue(value: number | null, format: ReportMetricFormat): string {
  if (value === null || Number.isNaN(value)) return 'Not enough data';
  switch (format) {
    case 'integer':
      return formatNumber(Math.round(value));
    case 'decimal':
      return value.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    case 'percent':
      return `${value.toFixed(1)}%`;
    case 'currency_minor':
      return formatKshTwoDecimals(Math.round(value));
    case 'kg':
      return `${value.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`;
    case 'grams':
      return `${value.toLocaleString('en-KE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} g`;
    case 'trays':
      return Number.isInteger(value)
        ? `${formatNumber(value)} trays`
        : `${value.toLocaleString('en-KE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} trays`;
  }
}

function formatCellValue(
  raw: string | number | boolean | null | undefined,
  format: ReportColumnDef['format'],
): string {
  if (raw === null || raw === undefined || raw === '') return '—';
  if (typeof raw === 'boolean') return raw ? 'Yes' : 'No';
  if (format === 'date') return typeof raw === 'string' ? formatDate(raw) : String(raw);
  if (format === 'text') return String(raw);
  if (typeof raw === 'number') {
    if (Number.isNaN(raw)) return '—';
    switch (format) {
      case 'integer':
        return formatNumber(Math.round(raw));
      case 'decimal':
        return raw.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      case 'percent':
        return `${raw.toFixed(1)}%`;
      case 'currency_minor':
        return formatKshTwoDecimals(Math.round(raw));
      case 'kg':
        return `${raw.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`;
      case 'grams':
        return `${raw.toLocaleString('en-KE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} g`;
      case 'trays':
        return Number.isInteger(raw)
          ? formatNumber(raw)
          : raw.toLocaleString('en-KE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    }
  }
  return String(raw);
}

function formatDeltaMagnitude(change: number, format: ReportMetricFormat): string {
  const abs = Math.abs(change);
  switch (format) {
    case 'integer':
      return formatNumber(Math.round(abs));
    case 'decimal':
      return abs.toFixed(2);
    case 'percent':
      return `${abs.toFixed(1)} pp`;
    case 'currency_minor':
      return formatKshTwoDecimals(Math.round(abs));
    case 'kg':
      return `${abs.toFixed(2)} kg`;
    case 'grams':
      return `${abs.toFixed(1)} g`;
    case 'trays':
      return Number.isInteger(abs) ? `${formatNumber(abs)} trays` : `${abs.toFixed(1)} trays`;
  }
}

function formatCompareLine(metric: ReportSummaryMetric): string | null {
  if (metric.previousValue === null) return null;
  const prevText = `Previous: ${formatMetricValue(metric.previousValue, metric.format)}`;
  const delta =
    metric.change !== null
      ? metric.change
      : metric.value !== null
        ? metric.value - metric.previousValue
        : null;
  if (delta === null) return prevText;
  if (delta === 0) return `${prevText} (no change)`;
  const dir = delta > 0 ? 'up' : 'down';
  const mag =
    metric.changePct !== null && Number.isFinite(metric.changePct)
      ? `${Math.abs(metric.changePct).toFixed(1)}%`
      : formatDeltaMagnitude(delta, metric.format);
  return `${prevText} (${dir} ${mag})`;
}

async function loadLogoDataUrl(): Promise<string | null> {
  if (typeof fetch !== 'function' || typeof FileReader === 'undefined') return null;
  try {
    const res = await fetch('/brand/logo-color-120.png', { credentials: 'same-origin' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

async function svgToPngDataUrl(
  svg: SVGSVGElement | null | undefined,
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (
    !svg ||
    typeof XMLSerializer === 'undefined' ||
    typeof Image === 'undefined' ||
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return null;
  }

  const rect = svg.getBoundingClientRect();
  const rawWidth = Number(svg.getAttribute('width')) || rect.width || 640;
  const rawHeight = Number(svg.getAttribute('height')) || rect.height || 220;
  if (rawWidth <= 0 || rawHeight <= 0) return null;

  let objectUrl: string | null = null;
  try {
    const clone = svg.cloneNode(true) as SVGSVGElement;
    if (!clone.getAttribute('xmlns')) {
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    clone.setAttribute('width', String(rawWidth));
    clone.setAttribute('height', String(rawHeight));
    const serialized = new XMLSerializer().serializeToString(clone);
    const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    objectUrl = URL.createObjectURL(blob);

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode SVG chart'));
      el.src = objectUrl!;
    });

    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(rawWidth * scale));
    canvas.height = Math.max(1, Math.round(rawHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    return {
      dataUrl: canvas.toDataURL('image/png'),
      width: rawWidth,
      height: rawHeight,
    };
  } catch {
    return null;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export async function exportReportPdf(options: ExportReportPdfOptions): Promise<string> {
  const { report, compare, generatedBy, chartSvg } = options;
  const filename = buildPdfFilename(report.slug, report.range.from, report.range.to);

  const [{ jsPDF }, autoTableModule, logoDataUrl, chartImage] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    loadLogoDataUrl(),
    report.series.points.length > 0 ? svgToPngDataUrl(chartSvg) : Promise.resolve(null),
  ]);
  const autoTable = autoTableModule.default;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - PAGE_MARGIN * 2;
  const maxBodyY = pageHeight - FOOTER_SAFE_BOTTOM;

  let y = PAGE_MARGIN;

  // 1. Header with farm logo (or graceful text fallback)
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', PAGE_MARGIN, y, 38, 7.5);
    } catch {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(...PINE_RGB);
      doc.text('Ziwani Management', PAGE_MARGIN, y + 5.5);
    }
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...PINE_RGB);
    doc.text('Ziwani Management', PAGE_MARGIN, y + 5.5);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED_RGB);
  doc.text(`Generated: ${formatGeneratedAtNairobi(report.generatedAt)}`, pageWidth - PAGE_MARGIN, y + 3, {
    align: 'right',
  });
  doc.text(`Generated by: ${generatedBy}`, pageWidth - PAGE_MARGIN, y + 7, {
    align: 'right',
  });

  y += 12;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(...INK_RGB);
  doc.text(report.title, PAGE_MARGIN, y + 4);
  y += 9;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...MUTED_RGB);
  const rangeText = `Date range: ${formatDate(report.range.from)} to ${formatDate(report.range.to)} (${report.range.days} days)`;
  doc.text(rangeText, PAGE_MARGIN, y);
  y += 4.5;

  if (report.comparisonRange) {
    doc.text(
      `Compared with: ${formatDate(report.comparisonRange.from)} to ${formatDate(report.comparisonRange.to)} (${report.comparisonRange.days} days)`,
      PAGE_MARGIN,
      y,
    );
    y += 4.5;
  }

  doc.setDrawColor(...BORDER_RGB);
  doc.setLineWidth(0.3);
  doc.line(PAGE_MARGIN, y, pageWidth - PAGE_MARGIN, y);
  y += 5;

  // 2. Summary metrics strip (3 columns)
  if (report.summary.length > 0) {
    const cols = 3;
    const gap = 3;
    const cardW = (contentWidth - gap * (cols - 1)) / cols;
    const cardH = compare ? 21 : 16;

    for (let i = 0; i < report.summary.length; i++) {
      const metric = report.summary[i]!;
      const col = i % cols;
      if (col === 0 && y + cardH > maxBodyY) {
        doc.addPage();
        y = PAGE_MARGIN;
      }
      const x = PAGE_MARGIN + col * (cardW + gap);

      doc.setFillColor(...SUBTLE_BG_RGB);
      doc.setDrawColor(...BORDER_RGB);
      doc.setLineWidth(0.25);
      doc.roundedRect(x, y, cardW, cardH, 1.5, 1.5, 'FD');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...MUTED_RGB);
      const labelLines = doc.splitTextToSize(metric.label, cardW - 5) as string[];
      doc.text(labelLines[0] ?? metric.label, x + 2.5, y + 4.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...INK_RGB);
      doc.text(formatMetricValue(metric.value, metric.format), x + 2.5, y + 10.5);

      if (compare) {
        const cmpLine = formatCompareLine(metric);
        if (cmpLine) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.5);
          doc.setTextColor(...MUTED_RGB);
          const wrapped = doc.splitTextToSize(cmpLine, cardW - 5) as string[];
          doc.text(wrapped[0] ?? cmpLine, x + 2.5, y + 16);
        }
      }

      if (col === cols - 1 || i === report.summary.length - 1) {
        y += cardH + gap;
      }
    }
    y += 3;
  }

  // 3. Embedded chart image (if available)
  if (chartImage) {
    const imgW = contentWidth;
    const rawH = (chartImage.height / chartImage.width) * imgW;
    const imgH = Math.min(rawH, 68);
    if (y + imgH + 10 > maxBodyY) {
      doc.addPage();
      y = PAGE_MARGIN;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...INK_RGB);
    doc.text(report.granularity === 'daily' ? 'Daily trend' : 'Monthly trend', PAGE_MARGIN, y + 2);
    y += 4.5;

    try {
      doc.addImage(chartImage.dataUrl, 'PNG', PAGE_MARGIN, y, imgW, imgH);
      y += imgH + 6;
    } catch {
      // Skip image cleanly if jsPDF rejects the canvas data URL
    }
  }

  // 4. Full report table with repeated headers and totals row
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...INK_RGB);
  if (y + 12 > maxBodyY) {
    doc.addPage();
    y = PAGE_MARGIN;
  }
  doc.text('Detailed breakdown', PAGE_MARGIN, y + 2);
  y += 4.5;

  if (report.rows.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(...MUTED_RGB);
    doc.text('No records found for the selected period.', PAGE_MARGIN, y + 4);
    y += 10;
  } else {
    const headRow = report.columns.map((c) => c.label);
    const bodyRows = report.rows.map((row) =>
      report.columns.map((c) => formatCellValue(row[c.key], c.format)),
    );

    const hasTotals = report.columns.some((c) => {
      const val = report.totals[c.key];
      return val !== undefined && val !== null && val !== '';
    });
    const footRows = hasTotals
      ? [
          report.columns.map((c, idx) => {
            const val = report.totals[c.key];
            if (val === undefined || val === null || val === '') {
              return idx === 0 ? 'Totals' : '—';
            }
            return formatCellValue(val, c.format);
          }),
        ]
      : undefined;

    const columnStyles: Record<number, { halign: 'left' | 'right' }> = {};
    report.columns.forEach((c, idx) => {
      columnStyles[idx] = {
        halign: c.format === 'text' || c.format === 'date' ? 'left' : 'right',
      };
    });

    autoTable(doc, {
      startY: y,
      head: [headRow],
      body: bodyRows,
      ...(footRows ? { foot: footRows } : {}),
      showHead: 'everyPage',
      showFoot: 'lastPage',
      margin: { top: PAGE_MARGIN, right: PAGE_MARGIN, bottom: FOOTER_SAFE_BOTTOM, left: PAGE_MARGIN },
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.5,
        textColor: INK_RGB,
        lineColor: BORDER_RGB,
        lineWidth: 0.15,
        cellPadding: 2,
      },
      headStyles: {
        fillColor: PINE_RGB,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      footStyles: {
        fillColor: SUBTLE_BG_RGB,
        textColor: INK_RGB,
        fontStyle: 'bold',
      },
      alternateRowStyles: {
        fillColor: [250, 250, 247],
      },
      columnStyles,
    });

    const lastTableY = (doc as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY;
    y = (typeof lastTableY === 'number' ? lastTableY : y + 10) + 7;
  }

  // 5. Notes & data limitations footer block
  const notesItems = deduplicateNotes(report.notes, report.definitions?.limitations ?? []);
  if (notesItems.length > 0) {
    if (y + 12 > maxBodyY) {
      doc.addPage();
      y = PAGE_MARGIN;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...INK_RGB);
    doc.text('Notes and data limitations', PAGE_MARGIN, y);
    y += 4.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED_RGB);

    for (const item of notesItems) {
      const wrapped = doc.splitTextToSize(`• ${item}`, contentWidth) as string[];
      const blockH = wrapped.length * 3.8 + 1;
      if (y + blockH > maxBodyY) {
        doc.addPage();
        y = PAGE_MARGIN;
      }
      doc.text(wrapped, PAGE_MARGIN, y);
      y += blockH;
    }
  }

  // 6. "Page X of Y" footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const footerY = pageHeight - 9;
    doc.setDrawColor(...BORDER_RGB);
    doc.setLineWidth(0.25);
    doc.line(PAGE_MARGIN, footerY - 3.5, pageWidth - PAGE_MARGIN, footerY - 3.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED_RGB);
    doc.text('Ziwani Poultry Farm', PAGE_MARGIN, footerY);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - PAGE_MARGIN, footerY, {
      align: 'right',
    });
  }

  // 7. Trigger download
  doc.save(filename);
  return filename;
}
