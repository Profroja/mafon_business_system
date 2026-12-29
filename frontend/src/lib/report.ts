import { brandName } from '@/lib/brand'
/**
 * Printable / downloadable reports in one house style (dark-blue title band, blue section titles,
 * dark-blue table headers, light-blue striped rows, red cells for problems).
 * The same document becomes a PDF (through the browser's "Save as PDF"), an Excel file or a CSV.
 */
import { downloadCSV, num } from './utils'

export type CellTone = 'red' | 'orange' | 'green' | 'muted'
export type Cell = string | number | null | undefined | { v: string | number; tone?: CellTone; bold?: boolean }

export interface ReportTable {
  /** Dark bar above the table, e.g. "SALES OF THE DAY" */
  band?: string
  headers: string[]
  align?: ('l' | 'r' | 'c')[]
  rows: Cell[][]
  /** Totals row */
  foot?: Cell[]
  /** Adds an S/N column (default true) */
  serial?: boolean
  empty?: string
}

export interface ReportSection {
  title?: string
  tables: ReportTable[]
}

export interface ReportDoc {
  /** File name without extension */
  file: string
  title: string
  subtitle?: string
  /** Small facts under the title: branch, period, prepared by… */
  meta?: { label: string; value: string }[]
  /** Headline figures, shown as one highlighted row */
  summary?: { label: string; value: Cell }[]
  sections: ReportSection[]
  /** Text for the line at the bottom of the page */
  footer?: string
  /** Signature boxes at the end (print only): who signed, when, and the drawn signature */
  signaturesTitle?: string
  signatures?: { role: string; name: string; at: string; extra?: string; image?: string }[]
}

const C = {
  band: '#1f3864',
  head: '#1f4e79',
  sub: '#2e75b6',
  stripe: '#deebf7',
  line: '#bdd7ee',
  foot: '#bdd7ee',
  text: '#1f2937',
  muted: '#64748b',
}
const TONE: Record<CellTone, string> = {
  red: 'background:#e02424;color:#ffffff;font-weight:bold;',
  orange: 'background:#ffc000;color:#1f2937;font-weight:bold;',
  green: 'color:#047857;font-weight:bold;',
  muted: `color:${C.muted};`,
}

const esc = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

function parts(c: Cell) {
  if (c && typeof c === 'object') return c
  return { v: c ?? '', tone: undefined, bold: false }
}

/** Every table, with the S/N column added */
function withSerial(t: ReportTable): ReportTable {
  if (t.serial === false) return t
  return {
    ...t,
    headers: ['S/N', ...t.headers],
    align: ['c', ...(t.align ?? t.headers.map(() => 'l' as const))],
    rows: t.rows.map((r, i) => [i + 1, ...r]),
    foot: t.foot ? ['', ...t.foot] : undefined,
  }
}

function widest(doc: ReportDoc) {
  const all = doc.sections.flatMap((s) => s.tables.map((t) => withSerial(t).headers.length))
  return Math.max(2, doc.summary?.length ?? 0, ...all)
}

/** The whole report as one HTML document. `excel` keeps numbers as numbers and uses only inline styles. */
export function reportHtml(doc: ReportDoc, excel = false) {
  const cols = widest(doc)
  const cell = (c: Cell, align: string, base: string) => {
    const { v, tone, bold } = parts(c)
    const isNum = typeof v === 'number'
    const shown = isNum && !excel ? num(v) : v
    const fmt = isNum && excel ? `mso-number-format:'\\#\\,\\#\\#0';` : excel ? "mso-number-format:'\\@';" : ''
    const al = align === 'r' ? 'right' : align === 'c' ? 'center' : 'left'
    return `<td style="${base}text-align:${al};${bold ? 'font-weight:bold;' : ''}${tone ? TONE[tone] : ''}${fmt}">${esc(shown)}</td>`
  }
  const td = `border:1px solid ${C.line};padding:5px 8px;font-size:11px;color:${C.text};`
  const th = `border:1px solid ${C.head};padding:7px 8px;font-size:10.5px;font-weight:bold;color:#ffffff;background:${C.head};text-align:center;`

  const table = (raw: ReportTable) => {
    const t = withSerial(raw)
    const n = t.headers.length
    const span = excel ? cols : n
    const al = (i: number) => t.align?.[i] ?? 'l'
    let h = `<table class="t" style="width:100%;border-collapse:collapse;margin:0 0 14px 0;">`
    if (t.band)
      h += `<tr><td colspan="${span}" style="background:${C.band};color:#ffffff;font-weight:bold;font-size:12px;letter-spacing:.5px;text-transform:uppercase;text-align:center;padding:7px;border:1px solid ${C.band};">${esc(t.band)}</td></tr>`
    h += `<tr>${t.headers.map((x) => `<th style="${th}">${esc(x)}</th>`).join('')}</tr>`
    if (!t.rows.length) h += `<tr><td colspan="${n}" style="${td}text-align:center;color:${C.muted};padding:12px;">${esc(t.empty ?? '—')}</td></tr>`
    t.rows.forEach((r, k) => {
      const bg = k % 2 ? `background:${C.stripe};` : 'background:#ffffff;'
      h += `<tr>${r.map((c, i) => cell(c, al(i), td + bg + (i === 0 && raw.serial !== false ? `color:${C.muted};` : ''))).join('')}</tr>`
    })
    if (t.foot) h += `<tr>${t.foot.map((c, i) => cell(c, al(i), `${td}background:${C.foot};font-weight:bold;`)).join('')}</tr>`
    return h + '</table>'
  }

  const today = new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  let body = ''
  // Title band
  body += `<table style="width:100%;border-collapse:collapse;margin-bottom:10px;"><tr><td colspan="${cols}" style="background:${C.band};padding:16px 18px;text-align:center;">
    <div style="color:#9dc3e6;font-size:11px;font-weight:bold;letter-spacing:2px;">${esc(brandName())}</div>
    <div style="color:#ffffff;font-size:24px;font-weight:bold;margin-top:4px;">${esc(doc.title)}</div>
    ${doc.subtitle ? `<div style="color:#dbe5f1;font-size:12px;margin-top:6px;">${esc(doc.subtitle)}</div>` : ''}
  </td></tr></table>`
  if (excel) body += '<br/>'
  // Facts
  if (doc.meta?.length) {
    body += `<table style="width:100%;border-collapse:collapse;margin-bottom:12px;"><tr>${doc.meta
      .map((m) => `<td style="padding:4px 8px;font-size:11px;color:${C.muted};border-bottom:1px solid ${C.line};"><b style="color:${C.text};">${esc(m.label)}:</b> ${esc(m.value)}</td>`)
      .join('')}</tr></table>`
  }
  // Headline figures
  if (doc.summary?.length) {
    body += `<table style="width:100%;border-collapse:collapse;margin-bottom:16px;"><tr>${doc.summary.map((s) => `<th style="${th}background:${C.sub};border-color:${C.sub};">${esc(s.label)}</th>`).join('')}</tr><tr>${doc.summary
      .map((s) => cell(s.value, 'c', `${td}background:${C.stripe};font-size:13px;font-weight:bold;padding:8px;`))
      .join('')}</tr></table>`
  }
  for (const s of doc.sections) {
    if (excel) body += '<br/>'
    if (s.title)
      body += excel
        ? `<table><tr><td colspan="${cols}" style="color:${C.sub};font-size:15px;font-weight:bold;text-align:center;">${esc(s.title)}</td></tr></table>`
        : `<div class="st" style="color:${C.sub};font-size:17px;font-weight:bold;text-align:center;margin:14px 0 8px;">${esc(s.title)}</div>`
    body += s.tables.map(table).join('')
  }
  if (!excel && doc.signatures?.length) {
    body += `<div class="st" style="color:${C.sub};font-size:15px;font-weight:bold;margin:18px 0 8px;">${esc(doc.signaturesTitle ?? '')}</div>`
    body += `<table style="width:100%;border-collapse:separate;border-spacing:8px 0;"><tr>${doc.signatures
      .map(
        (g) =>
          `<td style="vertical-align:top;border:1px solid #c9d1de;border-radius:6px;padding:8px;width:${Math.floor(100 / doc.signatures!.length)}%;">
<div style="font-size:11px;font-weight:bold;color:${C.sub};text-transform:uppercase;">${esc(g.role)}</div>
<div style="height:70px;display:flex;align-items:flex-end;justify-content:center;border-bottom:1px solid #8a94a6;margin:4px 0;">${g.image ? `<img src="${g.image}" style="max-height:66px;max-width:100%;"/>` : ''}</div>
<div style="font-size:12px;font-weight:bold;">${esc(g.name)}</div>
${g.extra ? `<div style="font-size:11px;">${esc(g.extra)}</div>` : ''}
<div style="font-size:10.5px;color:${C.muted};">${esc(g.at)}</div></td>`,
      )
      .join('')}</tr></table>`
  }
  body += excel
    ? `<br/><table><tr><td colspan="${cols}" style="font-size:9.5px;color:${C.muted};border-top:2px solid ${C.band};">${esc(doc.footer ?? brandName())} · ${esc(today)}</td></tr></table>`
    : `<div style="margin-top:14px;border-top:3px solid ${C.band};padding-top:5px;font-size:9.5px;color:${C.muted};display:flex;justify-content:space-between;"><span>${esc(doc.footer ?? brandName())}</span><span>${esc(today)}</span></div>`

  const landscape = cols > 8
  const css = excel
    ? ''
    : `<style>
  @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 10mm; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; margin: 0; padding: 12px; color: ${C.text}; }
  table { page-break-inside: auto; } tr { page-break-inside: avoid; }
  .st { page-break-after: avoid; }
</style>`
  const head = excel
    ? `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Report</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]--><style>td,th{font-family:Arial;}</style></head>`
    : `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(doc.file)}</title>${css}</head>`
  return `${head}<body style="font-family:Arial,Helvetica,sans-serif;">${body}</body></html>`
}

/** Opens the print window; the user picks "Save as PDF". */
export function downloadPdf(doc: ReportDoc) {
  const html = reportHtml(doc)
  const touch = window.matchMedia('(pointer: coarse)').matches
  if (touch) {
    // Phones print a page of their own more reliably than a hidden frame
    const w = window.open('', '_blank')
    if (w) {
      w.document.open()
      w.document.write(html.replace('</body>', '<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></body>'))
      w.document.close()
      return
    }
  }
  const f = document.createElement('iframe')
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;'
  document.body.appendChild(f)
  const d = f.contentDocument!
  d.open()
  d.write(html)
  d.close()
  const done = () => setTimeout(() => f.remove(), 500)
  f.contentWindow!.onafterprint = done
  setTimeout(() => {
    f.contentWindow!.focus()
    f.contentWindow!.print()
    setTimeout(done, 60_000)
  }, 300)
}

export function downloadExcel(doc: ReportDoc) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['﻿' + reportHtml(doc, true)], { type: 'application/vnd.ms-excel' }))
  a.download = `${doc.file}.xls`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function downloadReportCsv(doc: ReportDoc) {
  const plain = (c: Cell) => {
    const { v } = parts(c)
    return v as string | number
  }
  const rows: (string | number)[][] = [[brandName()], [doc.title]]
  if (doc.subtitle) rows.push([doc.subtitle])
  doc.meta?.forEach((m) => rows.push([m.label, m.value]))
  if (doc.summary?.length)
    rows.push(
      [],
      doc.summary.map((s) => s.label),
      doc.summary.map((s) => plain(s.value)),
    )
  for (const s of doc.sections) {
    rows.push([])
    if (s.title) rows.push([s.title])
    for (const raw of s.tables) {
      const t = withSerial(raw)
      if (t.band) rows.push([t.band])
      rows.push(t.headers, ...t.rows.map((r) => r.map(plain)))
      if (t.foot) rows.push(t.foot.map(plain))
    }
  }
  downloadCSV(`${doc.file}.csv`, rows)
}
