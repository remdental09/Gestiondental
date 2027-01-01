// These guards run in the same D1 batch as the adjustment. A failed guard rolls back the batch.
export const PAYMENT_ADJUSTMENT_GUARD = `SELECT CASE WHEN EXISTS (SELECT 1 FROM payments WHERE owner_id=? AND patient_id=? AND id=? AND amount=? AND method=? AND concept=? AND paid_on=? AND budget_id IS ?) AND (SELECT COUNT(*) FROM payments WHERE owner_id=? AND patient_id=? AND budget_id IS ?) = ? AND (SELECT COALESCE(SUM(amount),0) FROM payments WHERE owner_id=? AND patient_id=? AND budget_id IS ?) = ? AND (? IS NULL OR EXISTS (SELECT 1 FROM budgets WHERE owner_id=? AND patient_id=? AND id=? AND items=?)) AND COALESCE((SELECT id FROM payment_schedules WHERE owner_id=? AND patient_id=? AND budget_id=? AND status='active' LIMIT 1),'')=? THEN 1 ELSE abs(-9223372036854775808) END`;

export const ITEM_ALLOCATION_GUARD = `SELECT CASE WHEN
 (SELECT COUNT(*) FROM payment_allocations WHERE owner_id=? AND payment_id=?)=?
 AND NOT EXISTS (SELECT 1 FROM json_each(?) j WHERE NOT EXISTS (
 SELECT 1 FROM payment_allocations a WHERE a.owner_id=? AND a.payment_id=?
 AND a.id=json_extract(j.value,'$.id') AND a.item_index=json_extract(j.value,'$.item_index')
 AND a.item_label=json_extract(j.value,'$.item_label') AND a.amount=json_extract(j.value,'$.amount')))
 THEN 1 ELSE abs(-9223372036854775808) END`;

export const SCHEDULE_ALLOCATION_GUARD = (scope:"payment"|"schedule") => {
  const column=scope==="payment"?"payment_id":"schedule_id";
  return `SELECT CASE WHEN
   (SELECT COUNT(*) FROM payment_schedule_allocations WHERE owner_id=? AND ${column}=?)=?
   AND NOT EXISTS (SELECT 1 FROM json_each(?) j WHERE NOT EXISTS (
    SELECT 1 FROM payment_schedule_allocations a WHERE a.owner_id=? AND a.${column}=?
    AND a.id=json_extract(j.value,'$.id') AND a.payment_id=json_extract(j.value,'$.paymentId')
    AND a.installment_id=json_extract(j.value,'$.installmentId') AND a.schedule_id=json_extract(j.value,'$.scheduleId')
    AND a.amount=json_extract(j.value,'$.amount')))
   THEN 1 ELSE abs(-9223372036854775808) END`;
};
