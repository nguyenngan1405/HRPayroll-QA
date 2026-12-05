import { api } from "./api";

export async function downloadCsv(
  path: string, filters: URLSearchParams, filename: string,
  headers: string[], columns: string[],
  mapRow?: (row: Record<string, unknown>) => Record<string, unknown>,
) {
  const rows: Record<string, unknown>[] = [];
  for (let page = 1; ; page++) {
    const query = new URLSearchParams(filters);
    query.set("page_size", "200");
    query.set("page", String(page));
    const result = await api<{ items: Record<string, unknown>[]; total: number }>(`${path}?${query}`);
    rows.push(...result.items);
    if (rows.length >= result.total || result.items.length === 0) break;
  }
  const cell = (value: unknown) => {
    const text = String(value ?? "");
    const safe = typeof value === "string" && /^[\s]*[=+\-@]|^[\r\n\t]/.test(text) ? "'" + text : text;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  const data = [headers, ...rows.map(row => {
    const values = mapRow ? mapRow(row) : row;
    return columns.map(column => values[column]);
  })];
  const url = URL.createObjectURL(new Blob(["\uFEFF", data.map(row => row.map(cell).join(",")).join("\r\n")], {type: "text/csv;charset=utf-8"}));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
