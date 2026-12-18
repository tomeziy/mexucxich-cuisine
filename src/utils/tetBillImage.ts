import type { TetPreorder, TetStoreConfig } from '../types/tet.ts';
import { formatDisplayQty } from './format.ts';
import { getDeliveryMethodLabel, getFreeShipProgress } from './tetOrder.ts';

export interface RenderedTetBillImage {
  dataUrl: string;
  blob: Blob | null;
  filename: string;
}

const FONT_FAMILY = "'Plus Jakarta Sans', Arial, 'Helvetica Neue', Helvetica, sans-serif";
const CANVAS_WIDTH = 576; // 80mm thermal paper @ ~180-203 DPI
const PADDING_X = 24;
const CONTENT_WIDTH = CANVAS_WIDTH - PADDING_X * 2;

function formatVndPlain(amount: number): string {
  return `${Math.round(Number(amount) || 0).toLocaleString('vi-VN')}đ`;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  font: string
): string[] {
  const clean = String(text || '').trim();
  if (!clean) return [];
  ctx.font = font;
  const paragraphs = clean.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

function buildDeliverySummaryLines(order: TetPreorder): string[] {
  const method = order.deliveryMethod || 'delivery';
  const isPickup = method === 'pickup_doi_can' || method === 'pickup_long_bien';
  if (isPickup) {
    return [
      `Nhận hàng: ${getDeliveryMethodLabel(method)}`,
      `Giờ lấy: Thống nhất riêng với shop`,
    ];
  }
  return [
    `Địa chỉ: ${order.customerAddress || '(Chưa ghi địa chỉ)'}`,
    `Khung giờ: ${order.deliveryTimeSlot || 'Linh hoạt'}`,
  ];
}

/**
 * Render a sharp monochrome 80mm (576px) K80 thermal-printable PNG bill image client-side.
 * Zero external HTML-to-canvas dependency and immune to iOS / Messenger screenshot clipping.
 */
export async function renderTetBillK80Image(
  order: TetPreorder,
  config: Pick<TetStoreConfig, 'campaignTitle' | 'hotline' | 'freeShipThreshold' | 'shipPolicyNote'>
): Promise<RenderedTetBillImage> {
  const filename = `Bill_Tet_Mexucxich_${order.id}.png`;
  if (typeof document === 'undefined') {
    return { dataUrl: '', blob: null, filename };
  }

  if (typeof document.fonts?.ready?.then === 'function') {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font loading timeout
    }
  }

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = CANVAS_WIDTH;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) {
    return { dataUrl: '', blob: null, filename };
  }

  const freeThreshold = Number(config.freeShipThreshold) > 0 ? Number(config.freeShipThreshold) : 2000000;
  const freeShip = getFreeShipProgress(order.subtotal, freeThreshold);

  const calloutLines: string[] = [
    `Khách: ${order.customerName}`,
    `SĐT: ${order.customerPhone}`,
    ...buildDeliverySummaryLines(order),
    `Ngày hẹn: ${order.deliveryDateLunar} (${order.deliveryDateSolar})`,
  ];
  if (order.note) {
    calloutLines.push(`Ghi chú: ${order.note}`);
  }

  const wrappedCallout: string[] = [];
  for (const line of calloutLines) {
    wrappedCallout.push(...wrapText(mctx, line, CONTENT_WIDTH - 24, `600 20px ${FONT_FAMILY}`));
  }

  const preparedItems = (order.items || []).map(it => {
    const unitAlreadyHasVariant =
      it.variantLabel &&
      it.unit &&
      it.unit.toLowerCase().includes(it.variantLabel.toLowerCase());
    const fullName =
      it.variantLabel && !unitAlreadyHasVariant
        ? `${it.name} (${it.variantLabel})`
        : it.name;
    const nameLines = wrapText(mctx, fullName, 310, `700 19px ${FONT_FAMILY}`);
    const noteLines = it.note
      ? wrapText(mctx, `↳ ${it.note}`, 310, `italic 16px ${FONT_FAMILY}`)
      : [];
    const subLine = `${formatDisplayQty(it.qty)} × ${formatVndPlain(it.unitPrice)} (${it.unit})`;
    return {
      item: it,
      nameLines,
      noteLines,
      subLine,
      rowHeight: Math.max(54, nameLines.length * 24 + 24 + noteLines.length * 20 + 12),
    };
  });

  const shipTitle = freeShip.isFreeShip
    ? '★ ĐƠN HÀNG ĐỦ ĐIỀU KIỆN FREESHIP ★'
    : `CHƯA GỒM PHÍ SHIP (Mua thêm ${formatVndPlain(freeShip.remaining)} để Freeship)`;
  const shipTitleLines = wrapText(mctx, shipTitle, CONTENT_WIDTH - 24, `700 18px ${FONT_FAMILY}`);
  const shipPolicyText =
    config.shipPolicyNote ||
    'Ship 30k: 5 quận nội thành cũ & Long Biên | 40k: quận khác (Shop chốt riêng sau)';
  const shipPolicyLines = wrapText(mctx, shipPolicyText, CONTENT_WIDTH - 24, `500 16px ${FONT_FAMILY}`);

  // Pass 1: exact vertical measurement
  let y = 26;
  y += 32; // Store name
  y += 24; // Campaign title
  y += 24; // Hotline
  y += 20; // Divider + gap
  y += 30; // #Order ID + created date
  const calloutHeight = 16 + wrappedCallout.length * 27 + 12;
  y += calloutHeight + 16;
  y += 32; // Table header
  for (const row of preparedItems) {
    y += row.rowHeight;
  }
  y += 18; // Divider
  y += 44; // Subtotal row
  const shipBoxHeight = 16 + shipTitleLines.length * 23 + shipPolicyLines.length * 21 + 14;
  y += shipBoxHeight + 20;
  y += 46; // Footer thank you

  const totalHeight = Math.ceil(y);
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_WIDTH;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: '', blob: null, filename };
  }

  // Pure white paper background & crisp black ink for K80 thermal head
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, CANVAS_WIDTH, totalHeight);
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#000000';

  const drawDashedLine = (lineY: number) => {
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1.5;
    ctx.moveTo(PADDING_X, lineY);
    ctx.lineTo(CANVAS_WIDTH - PADDING_X, lineY);
    ctx.stroke();
    ctx.restore();
  };

  let curY = 28;
  ctx.textAlign = 'center';
  ctx.font = `900 26px ${FONT_FAMILY}`;
  ctx.fillText('MEXUCXICH CUISINE', CANVAS_WIDTH / 2, curY + 20);
  curY += 32;

  ctx.font = `700 17px ${FONT_FAMILY}`;
  ctx.fillText(config.campaignTitle || 'MENU TẾT 2027', CANVAS_WIDTH / 2, curY + 14);
  curY += 24;

  ctx.font = `600 16px ${FONT_FAMILY}`;
  ctx.fillText(`Hotline: ${config.hotline || '0904047976'}`, CANVAS_WIDTH / 2, curY + 14);
  curY += 22;

  drawDashedLine(curY + 6);
  curY += 18;

  // Order code & timestamp
  ctx.textAlign = 'left';
  ctx.font = `900 22px ${FONT_FAMILY}`;
  ctx.fillText(`ĐƠN #${order.id}`, PADDING_X, curY + 18);

  const createdStr = new Date(order.createdAt || Date.now()).toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  ctx.textAlign = 'right';
  ctx.font = `500 16px ${FONT_FAMILY}`;
  ctx.fillText(createdStr, CANVAS_WIDTH - PADDING_X, curY + 18);
  curY += 32;

  // Delivery / Pickup Callout Header Box
  ctx.lineWidth = 2;
  ctx.strokeRect(PADDING_X, curY, CONTENT_WIDTH, calloutHeight);
  ctx.textAlign = 'left';
  ctx.font = `600 20px ${FONT_FAMILY}`;
  let cy = curY + 28;
  for (const line of wrappedCallout) {
    ctx.fillText(line, PADDING_X + 12, cy);
    cy += 27;
  }
  curY += calloutHeight + 16;

  // Table header
  ctx.font = `800 16px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.fillText('MÓN ĐẶT', PADDING_X, curY + 14);
  ctx.textAlign = 'center';
  ctx.fillText('SL', 380, curY + 14);
  ctx.textAlign = 'right';
  ctx.fillText('THÀNH TIỀN', CANVAS_WIDTH - PADDING_X, curY + 14);
  curY += 22;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PADDING_X, curY);
  ctx.lineTo(CANVAS_WIDTH - PADDING_X, curY);
  ctx.stroke();
  curY += 10;

  // Item rows
  for (const row of preparedItems) {
    let ry = curY + 18;
    ctx.textAlign = 'left';
    ctx.font = `700 19px ${FONT_FAMILY}`;
    for (const nl of row.nameLines) {
      ctx.fillText(nl, PADDING_X, ry);
      ry += 24;
    }

    ctx.font = `500 16px ${FONT_FAMILY}`;
    ctx.fillText(row.subLine, PADDING_X, ry);
    ry += 22;

    if (row.noteLines.length > 0) {
      ctx.font = `italic 16px ${FONT_FAMILY}`;
      for (const noteLine of row.noteLines) {
        ctx.fillText(noteLine, PADDING_X, ry);
        ry += 20;
      }
    }

    ctx.textAlign = 'center';
    ctx.font = `800 19px ${FONT_FAMILY}`;
    ctx.fillText(formatDisplayQty(row.item.qty), 380, curY + 20);

    ctx.textAlign = 'right';
    ctx.font = `800 19px ${FONT_FAMILY}`;
    ctx.fillText(formatVndPlain(row.item.lineTotal), CANVAS_WIDTH - PADDING_X, curY + 20);

    curY += row.rowHeight;
    drawDashedLine(curY - 6);
  }

  curY += 10;
  ctx.textAlign = 'left';
  ctx.font = `900 22px ${FONT_FAMILY}`;
  ctx.fillText('TỔNG TIỀN HÀNG:', PADDING_X, curY + 24);
  ctx.textAlign = 'right';
  ctx.font = `900 26px ${FONT_FAMILY}`;
  ctx.fillText(formatVndPlain(order.subtotal), CANVAS_WIDTH - PADDING_X, curY + 24);
  curY += 44;

  // Shipping Policy Box
  ctx.lineWidth = 1.5;
  ctx.strokeRect(PADDING_X, curY, CONTENT_WIDTH, shipBoxHeight);
  let sy = curY + 24;
  ctx.textAlign = 'center';
  ctx.font = `700 18px ${FONT_FAMILY}`;
  for (const sl of shipTitleLines) {
    ctx.fillText(sl, CANVAS_WIDTH / 2, sy);
    sy += 23;
  }
  ctx.font = `500 16px ${FONT_FAMILY}`;
  for (const pl of shipPolicyLines) {
    ctx.fillText(pl, CANVAS_WIDTH / 2, sy);
    sy += 21;
  }
  curY += shipBoxHeight + 22;

  ctx.textAlign = 'center';
  ctx.font = `700 17px ${FONT_FAMILY}`;
  ctx.fillText('Cảm ơn Quý khách - Chúc Mừng Năm Mới 2027!', CANVAS_WIDTH / 2, curY + 12);

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob | null>(resolve => {
    try {
      canvas.toBlob(b => resolve(b), 'image/png');
    } catch {
      resolve(null);
    }
  });

  return { dataUrl, blob, filename };
}

export function downloadTetBillImage(dataUrl: string, filename: string): boolean {
  if (typeof document === 'undefined' || !dataUrl) return false;
  try {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return true;
  } catch {
    return false;
  }
}
