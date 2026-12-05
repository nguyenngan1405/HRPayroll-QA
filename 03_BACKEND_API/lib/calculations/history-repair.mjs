// Pure reconciliation helpers: existing records always win.
export function missingRows(existing, proposed, key) {
  const seen=new Set(existing.map(key));
  return proposed.filter(row=>{const k=key(row);if(seen.has(k))return false;seen.add(k);return true;});
}
export function missingPublishedSlips(run,items,slips) {
  if(run.status!=='published') return [];
  return missingRows(slips,items.filter(i=>i.run_id===run.id).map(i=>({payroll_item_id:i.id,employee_id:i.employee_id,run_id:run.id,year:run.year,month:run.month})),r=>r.payroll_item_id);
}
