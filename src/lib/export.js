import { escapeHtml } from './dom.js';
import { fmtDate, fmtDateTime, fmtPlainNum } from './format.js';

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Prevent Excel formula injection when exporting CSV */
function csvCell(value) {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function exportReportPDF() {
  window.print();
}

export function exportReportCSV(report) {
  const header = ['المادة', 'الفئة', 'الوحدة', 'رصيد أول المدة', 'الوارد', 'الصادر', 'رصيد آخر المدة'];
  const lines = [header.map(csvCell).join(',')];

  for (const r of report.rows) {
    lines.push([
      r.item_name,
      r.category,
      r.unit,
      fmtPlainNum(r.open_stock),
      fmtPlainNum(r.total_in),
      fmtPlainNum(r.total_out),
      fmtPlainNum(r.close_stock),
    ].map(csvCell).join(','));
  }

  lines.push([
    'الإجمالي',
    '',
    '',
    '',
    fmtPlainNum(report.totalIn),
    fmtPlainNum(report.totalOut),
    '',
  ].map(csvCell).join(','));

  const blob = new Blob(['\uFEFF', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  triggerDownload(blob, `تقرير_التموين_${report.fromDate}_${report.toDate}.csv`);
}

export function exportReportWord(report) {
  const rowsHtml = report.rows.length
    ? report.rows.map((r) => `
      <tr>
        <td>${escapeHtml(r.item_name)} (${escapeHtml(r.unit)})</td>
        <td>${escapeHtml(r.category)}</td>
        <td>${escapeHtml(fmtPlainNum(r.open_stock))}</td>
        <td style="color:#15803d;font-weight:bold">${escapeHtml(fmtPlainNum(r.total_in))}</td>
        <td style="color:#b91c1c;font-weight:bold">${escapeHtml(fmtPlainNum(r.total_out))}</td>
        <td style="font-weight:bold">${escapeHtml(fmtPlainNum(r.close_stock))}</td>
      </tr>`).join('')
    : '<tr><td colspan="6">لا توجد حركات في هذه الفترة</td></tr>';

  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" dir="rtl" lang="ar">
<head>
<meta charset="utf-8">
<title>تقرير حركة التموين الغذائي</title>
<style>
  body { font-family: Arial, Tahoma, sans-serif; direction: rtl; color: #111; }
  h2 { text-align: center; color: #15803d; margin-bottom: 4px; }
  p.sub { text-align: center; color: #555; font-size: 13px; margin-top: 0; }
  table { border-collapse: collapse; width: 100%; margin-top: 14px; font-size: 13px; }
  th, td { border: 1px solid #999; padding: 7px; text-align: center; }
  th { background: #15803d; color: #fff; }
  tfoot td { background: #eef3ef; font-weight: bold; }
</style>
</head>
<body>
  <h2>تقرير حركة التموين الغذائي</h2>
  <p class="sub">الفترة من ${escapeHtml(fmtDate(report.fromDate))} إلى ${escapeHtml(fmtDate(report.toDate))}${report.category ? ` • الفئة: ${escapeHtml(report.category)}` : ''}</p>
  <table>
    <thead>
      <tr>
        <th>المادة</th>
        <th>الفئة</th>
        <th>رصيد أول المدة</th>
        <th>الوارد</th>
        <th>الصادر</th>
        <th>رصيد آخر المدة</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
    <tfoot>
      <tr>
        <td colspan="3">الإجمالي</td>
        <td style="color:#15803d">${escapeHtml(fmtPlainNum(report.totalIn))}</td>
        <td style="color:#b91c1c">${escapeHtml(fmtPlainNum(report.totalOut))}</td>
        <td>—</td>
      </tr>
    </tfoot>
  </table>
  <p class="sub" style="margin-top:16px">تم التوليد بتاريخ: ${escapeHtml(fmtDateTime(report.generatedAt))}</p>
</body>
</html>`;

  const blob = new Blob(['\uFEFF', html], { type: 'application/msword;charset=utf-8' });
  triggerDownload(blob, `تقرير_التموين_${report.fromDate}_${report.toDate}.doc`);
}

/**
 * Dependency-free high-DPI RTL PNG report renderer using HTML5 Canvas.
 * Works reliably offline and under strict CSP without external html2canvas scripts.
 */
export function exportReportPNG(report) {
  const scale = 2;
  const width = 960;
  const pad = 36;
  const headerHeight = 110;
  const tableHeaderH = 44;
  const rowH = 40;
  const footerH = 84;
  const bodyRows = Math.max(1, report.rows.length);
  const height = headerHeight + tableHeaderH + (bodyRows + 1) * rowH + footerH;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.direction = 'rtl';

  // Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Header Banner
  ctx.fillStyle = '#15803d';
  ctx.fillRect(0, 0, width, 92);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = 'bold 24px "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif';
  ctx.fillText('تقرير حركة التموين الغذائي', width / 2, 42);

  ctx.font = '14px "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif';
  const sub = `من ${fmtDate(report.fromDate)} إلى ${fmtDate(report.toDate)}${report.category ? ` • الفئة: ${report.category}` : ''}`;
  ctx.fillText(sub, width / 2, 70);

  // Column definitions (right-to-left)
  const cols = [
    { label: 'المادة', w: 250 },
    { label: 'الفئة', w: 158 },
    { label: 'أول المدة', w: 120 },
    { label: 'الوارد', w: 120 },
    { label: 'الصادر', w: 120 },
    { label: 'آخر المدة', w: 120 },
  ];

  const startX = width - pad;
  let y = headerHeight;

  // Table header
  ctx.fillStyle = '#166534';
  ctx.fillRect(pad, y, width - pad * 2, tableHeaderH);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 14px "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif';
  ctx.textBaseline = 'middle';

  let x = startX;
  for (const c of cols) {
    ctx.textAlign = 'center';
    ctx.fillText(c.label, x - c.w / 2, y + tableHeaderH / 2);
    x -= c.w;
  }
  y += tableHeaderH;

  // Table rows
  ctx.font = '13.5px "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif';
  if (!report.rows.length) {
    ctx.fillStyle = '#f8faf8';
    ctx.fillRect(pad, y, width - pad * 2, rowH);
    ctx.fillStyle = '#666666';
    ctx.textAlign = 'center';
    ctx.fillText('لا توجد حركات مسجلة في هذه الفترة', width / 2, y + rowH / 2);
    y += rowH;
  } else {
    report.rows.forEach((r, idx) => {
      ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f4f7f5';
      ctx.fillRect(pad, y, width - pad * 2, rowH);

      ctx.strokeStyle = '#d7e2da';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad, y + rowH);
      ctx.lineTo(width - pad, y + rowH);
      ctx.stroke();

      const values = [
        `${r.item_name} (${r.unit})`,
        r.category,
        fmtPlainNum(r.open_stock),
        fmtPlainNum(r.total_in),
        fmtPlainNum(r.total_out),
        fmtPlainNum(r.close_stock),
      ];
      const colors = ['#122119', '#52665a', '#122119', '#15803d', '#b91c1c', '#122119'];

      let cx = startX;
      values.forEach((val, ci) => {
        ctx.fillStyle = colors[ci];
        ctx.font = ci === 5 || ci === 0
          ? 'bold 13.5px "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif'
          : '13.5px "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif';
        ctx.textAlign = ci === 0 ? 'right' : 'center';
        const tx = ci === 0 ? cx - 12 : cx - cols[ci].w / 2;
        ctx.fillText(String(val).slice(0, 32), tx, y + rowH / 2);
        cx -= cols[ci].w;
      });
      y += rowH;
    });
  }

  // Totals row
  ctx.fillStyle = '#dcfce7';
  ctx.fillRect(pad, y, width - pad * 2, rowH);
  ctx.font = 'bold 14px "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif';
  let tx = startX;
  const totalVals = ['الإجمالي', '', '—', fmtPlainNum(report.totalIn), fmtPlainNum(report.totalOut), '—'];
  const totalColors = ['#14532d', '#14532d', '#52665a', '#15803d', '#b91c1c', '#52665a'];
  totalVals.forEach((val, ci) => {
    ctx.fillStyle = totalColors[ci];
    ctx.textAlign = ci === 0 ? 'right' : 'center';
    const px = ci === 0 ? tx - 12 : tx - cols[ci].w / 2;
    ctx.fillText(val, px, y + rowH / 2);
    tx -= cols[ci].w;
  });
  y += rowH;

  // Footer
  ctx.fillStyle = '#52665a';
  ctx.font = '12px "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`تم التوليد بتاريخ: ${fmtDateTime(report.generatedAt)} • إدارة التموين الغذائي`, width / 2, y + 36);

  canvas.toBlob((blob) => {
    if (blob) triggerDownload(blob, `تقرير_التموين_${report.fromDate}_${report.toDate}.png`);
  }, 'image/png');
}

export function downloadJson(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  triggerDownload(blob, filename);
}
