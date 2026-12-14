// Mark first in D1, then remove the immutable object. A concurrent payment can only promote a pending row.
type ReceiptCleanupEnv = { DB?: D1Database; BUCKET?: R2Bucket };
export async function sweepReceiptDrafts(env:ReceiptCleanupEnv, now = new Date()) {
  if (!env.DB || !env.BUCKET) return { skipped:true };
  const cutoff = new Date(now.getTime()-24*60*60*1000).toISOString();
  await env.DB.prepare("UPDATE clinical_images SET kind='Comprobante de pago descartado' WHERE id IN (SELECT id FROM clinical_images WHERE kind='Comprobante de pago pendiente' AND added_at<? ORDER BY id LIMIT 100)").bind(cutoff).run();
  const rows = await env.DB.prepare("SELECT id, owner_id, patient_id, object_key FROM clinical_images WHERE kind='Comprobante de pago descartado' ORDER BY id LIMIT 100").all<{id:number;owner_id:string;patient_id:number;object_key:string}>();
  let removed=0, failed=0;
  for (const row of rows.results ?? []) {
    // Only objects under our immutable namespace can be removed.
    if (!row.object_key.startsWith(row.owner_id+"/"+row.patient_id+"/payment-receipt/")) { failed++; continue; }
    try {
      await env.BUCKET.delete(row.object_key);
      await env.DB.prepare("DELETE FROM clinical_images WHERE id=? AND kind='Comprobante de pago descartado' AND object_key=?").bind(row.id,row.object_key).run();
      removed++;
    } catch { failed++; }
  }
  return {removed,failed};
}
