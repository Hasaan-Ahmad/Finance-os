-- Hand-written constraints and triggers that Prisma cannot express.
-- Each block cites the invariant it enforces (Architecture.md §13).
-- Application code is the primary enforcement; these are the safety net.

-- ─────────────────────────────────────────────────────────────
-- CHECK constraints
-- ─────────────────────────────────────────────────────────────

ALTER TABLE "currency" ADD CONSTRAINT "currency_code_format" CHECK ("code" ~ '^[A-Z]{3}$');
ALTER TABLE "currency" ADD CONSTRAINT "currency_minor_units_range" CHECK ("minorUnits" BETWEEN 0 AND 4);

ALTER TABLE "tax_rate" ADD CONSTRAINT "tax_rate_percent_range" CHECK ("ratePercent" >= 0 AND "ratePercent" <= 100);

ALTER TABLE "invoice_number_series" ADD CONSTRAINT "series_padding_range" CHECK ("padding" BETWEEN 1 AND 8);
ALTER TABLE "invoice_number_sequence" ADD CONSTRAINT "sequence_next_value_positive" CHECK ("nextValue" >= 1);

-- INV-09: drafts have no number; issued/void invoices always have one.
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_number_matches_status"
  CHECK ((("status" = 'DRAFT') AND "number" IS NULL) OR (("status" <> 'DRAFT') AND "number" IS NOT NULL));
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_due_after_invoice_date" CHECK ("dueDate" >= "invoiceDate");
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_void_has_timestamp"
  CHECK (("status" <> 'VOID') OR ("voidedAt" IS NOT NULL AND "voidReason" IS NOT NULL));
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_amounts_non_negative"
  CHECK ("discountValue" >= 0 AND "subtotal" >= 0 AND "discountTotal" >= 0 AND "taxTotal" >= 0 AND "total" >= 0);
-- INV-06: total = subtotal - discount + tax
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_total_consistent"
  CHECK ("total" = "subtotal" - "discountTotal" + "taxTotal");
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_discount_not_above_subtotal" CHECK ("discountTotal" <= "subtotal");

ALTER TABLE "invoice_line" ADD CONSTRAINT "invoice_line_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "invoice_line" ADD CONSTRAINT "invoice_line_unit_price_non_negative" CHECK ("unitPrice" >= 0);
ALTER TABLE "invoice_line" ADD CONSTRAINT "invoice_line_taxable_consistent"
  CHECK ("taxableAmount" = "lineSubtotal" - "allocatedDiscount" AND "allocatedDiscount" >= 0);

ALTER TABLE "payment" ADD CONSTRAINT "payment_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "payment" ADD CONSTRAINT "payment_void_has_timestamp"
  CHECK (("status" <> 'VOIDED') OR ("voidedAt" IS NOT NULL AND "voidReason" IS NOT NULL));
ALTER TABLE "payment_allocation" ADD CONSTRAINT "payment_allocation_amount_positive" CHECK ("amount" > 0);

ALTER TABLE "expense" ADD CONSTRAINT "expense_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "budget" ADD CONSTRAINT "budget_limit_positive" CHECK ("monthlyLimit" > 0);
ALTER TABLE "budget_period" ADD CONSTRAINT "budget_period_limit_positive" CHECK ("limitAmount" > 0);
ALTER TABLE "financial_account" ADD CONSTRAINT "financial_account_last4_format"
  CHECK ("last4" IS NULL OR "last4" ~ '^[0-9]{4}$');

-- ─────────────────────────────────────────────────────────────
-- INV-05: issued invoices are immutable (except due date, internal
-- note and the transition to VOID). Status only moves forward.
-- ─────────────────────────────────────────────────────────────

CREATE FUNCTION fos_guard_invoice_update() RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'VOID' THEN
    -- Void is terminal; only the internal note may change.
    IF ROW(NEW."status", NEW."number", NEW."total", NEW."dueDate", NEW."customerId", NEW."currency",
           NEW."voidedAt", NEW."voidReason", NEW."snapshot")
       IS DISTINCT FROM
       ROW(OLD."status", OLD."number", OLD."total", OLD."dueDate", OLD."customerId", OLD."currency",
           OLD."voidedAt", OLD."voidReason", OLD."snapshot") THEN
      RAISE EXCEPTION 'INV-05: void invoices are immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD."status" = 'ISSUED' THEN
    IF NEW."status" NOT IN ('ISSUED', 'VOID') THEN
      RAISE EXCEPTION 'INV-05: issued invoices cannot return to draft' USING ERRCODE = 'check_violation';
    END IF;
    IF ROW(NEW."customerId", NEW."number", NEW."seriesId", NEW."invoiceDate", NEW."currency",
           NEW."discountType", NEW."discountValue", NEW."subtotal", NEW."discountTotal",
           NEW."taxTotal", NEW."total", NEW."calcVersion", NEW."roundingMode", NEW."notes",
           NEW."terms", NEW."paymentInstructions", NEW."snapshot", NEW."snapshotHash",
           NEW."issuedAt", NEW."issuedById")
       IS DISTINCT FROM
       ROW(OLD."customerId", OLD."number", OLD."seriesId", OLD."invoiceDate", OLD."currency",
           OLD."discountType", OLD."discountValue", OLD."subtotal", OLD."discountTotal",
           OLD."taxTotal", OLD."total", OLD."calcVersion", OLD."roundingMode", OLD."notes",
           OLD."terms", OLD."paymentInstructions", OLD."snapshot", OLD."snapshotHash",
           OLD."issuedAt", OLD."issuedById") THEN
      RAISE EXCEPTION 'INV-05: financial content of an issued invoice cannot change' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER invoice_guard_update BEFORE UPDATE ON "invoice"
  FOR EACH ROW EXECUTE FUNCTION fos_guard_invoice_update();

-- Issued/void invoices can only disappear through a workspace cascade
-- (pg_trigger_depth() > 1 when fired by a foreign-key cascade).
CREATE FUNCTION fos_guard_invoice_delete() RETURNS trigger AS $$
BEGIN
  IF OLD."status" <> 'DRAFT' AND pg_trigger_depth() <= 1 THEN
    RAISE EXCEPTION 'INV-05/INV-10: issued or void invoices cannot be deleted' USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER invoice_guard_delete BEFORE DELETE ON "invoice"
  FOR EACH ROW EXECUTE FUNCTION fos_guard_invoice_delete();

-- Lines and their taxes may only change while the parent invoice is a draft.
CREATE FUNCTION fos_guard_invoice_children() RETURNS trigger AS $$
DECLARE
  parent_status "InvoiceStatus";
  target_invoice uuid;
BEGIN
  IF TG_TABLE_NAME = 'invoice_line' OR TG_TABLE_NAME = 'invoice_tax_total' THEN
    target_invoice := COALESCE(NEW."invoiceId", OLD."invoiceId");
  ELSE
    SELECT l."invoiceId" INTO target_invoice FROM "invoice_line" l WHERE l."id" = COALESCE(NEW."lineId", OLD."lineId");
  END IF;
  SELECT i."status" INTO parent_status FROM "invoice" i WHERE i."id" = target_invoice;
  -- Parent gone (cascade in progress) or still a draft: allowed.
  IF parent_status IS NULL OR parent_status = 'DRAFT' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  -- Allowed during the issue transaction itself: the invoice is updated to ISSUED
  -- after its lines are written, so any change here means the invoice was already issued.
  RAISE EXCEPTION 'INV-05: lines of an issued invoice cannot change' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER invoice_line_guard BEFORE INSERT OR UPDATE OR DELETE ON "invoice_line"
  FOR EACH ROW EXECUTE FUNCTION fos_guard_invoice_children();
CREATE TRIGGER invoice_line_tax_guard BEFORE INSERT OR UPDATE OR DELETE ON "invoice_line_tax"
  FOR EACH ROW EXECUTE FUNCTION fos_guard_invoice_children();
CREATE TRIGGER invoice_tax_total_guard BEFORE INSERT OR UPDATE OR DELETE ON "invoice_tax_total"
  FOR EACH ROW EXECUTE FUNCTION fos_guard_invoice_children();

-- ─────────────────────────────────────────────────────────────
-- Payments: never hard-deleted (except workspace cascade); amount fixed.
-- ─────────────────────────────────────────────────────────────

CREATE FUNCTION fos_guard_payment() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() <= 1 THEN
      RAISE EXCEPTION 'Payments cannot be deleted; void them instead' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF ROW(NEW."amount", NEW."currency", NEW."customerId", NEW."paymentDate")
     IS DISTINCT FROM ROW(OLD."amount", OLD."currency", OLD."customerId", OLD."paymentDate") THEN
    RAISE EXCEPTION 'Recorded payment amount, currency, customer and date are immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" = 'VOIDED' AND NEW."status" <> 'VOIDED' THEN
    RAISE EXCEPTION 'Voided payments cannot be restored' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payment_guard BEFORE UPDATE OR DELETE ON "payment"
  FOR EACH ROW EXECUTE FUNCTION fos_guard_payment();

-- ─────────────────────────────────────────────────────────────
-- Payment allocations (INV-13, INV-14, INV-28)
-- ─────────────────────────────────────────────────────────────

-- Row-level: allocations are immutable except for reversal; only to
-- issued invoices of the same customer and currency as the payment.
CREATE FUNCTION fos_guard_allocation_row() RETURNS trigger AS $$
DECLARE
  inv record;
  pay record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() <= 1 THEN
      RAISE EXCEPTION 'INV-28: allocations cannot be deleted; reverse them instead' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW."amount", NEW."paymentId", NEW."invoiceId", NEW."workspaceId")
       IS DISTINCT FROM ROW(OLD."amount", OLD."paymentId", OLD."invoiceId", OLD."workspaceId") THEN
      RAISE EXCEPTION 'INV-28: allocations are immutable' USING ERRCODE = 'check_violation';
    END IF;
    IF OLD."reversedAt" IS NOT NULL AND NEW."reversedAt" IS DISTINCT FROM OLD."reversedAt" THEN
      RAISE EXCEPTION 'INV-28: a reversed allocation cannot be changed' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  SELECT i."status", i."customerId", i."currency" INTO inv FROM "invoice" i WHERE i."id" = NEW."invoiceId";
  SELECT p."status", p."customerId", p."currency" INTO pay FROM "payment" p WHERE p."id" = NEW."paymentId";
  IF inv."status" <> 'ISSUED' THEN
    RAISE EXCEPTION 'INV-13: allocations only to issued invoices' USING ERRCODE = 'check_violation';
  END IF;
  IF pay."status" <> 'RECORDED' THEN
    RAISE EXCEPTION 'INV-13: allocations only from recorded payments' USING ERRCODE = 'check_violation';
  END IF;
  IF inv."customerId" <> pay."customerId" OR inv."currency" <> pay."currency" THEN
    RAISE EXCEPTION 'INV-13: invoice and payment must share customer and currency' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payment_allocation_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "payment_allocation"
  FOR EACH ROW EXECUTE FUNCTION fos_guard_allocation_row();

-- Deferred sum check at commit: never over-allocate an invoice or a payment.
CREATE FUNCTION fos_check_allocation_sums() RETURNS trigger AS $$
DECLARE
  inv_total numeric;
  inv_allocated numeric;
  pay_amount numeric;
  pay_allocated numeric;
BEGIN
  SELECT i."total" INTO inv_total FROM "invoice" i WHERE i."id" = NEW."invoiceId";
  SELECT COALESCE(SUM(a."amount"), 0) INTO inv_allocated
    FROM "payment_allocation" a WHERE a."invoiceId" = NEW."invoiceId" AND a."reversedAt" IS NULL;
  IF inv_allocated > inv_total THEN
    RAISE EXCEPTION 'INV-13: allocations (%) exceed invoice total (%)', inv_allocated, inv_total
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT p."amount" INTO pay_amount FROM "payment" p WHERE p."id" = NEW."paymentId";
  SELECT COALESCE(SUM(a."amount"), 0) INTO pay_allocated
    FROM "payment_allocation" a WHERE a."paymentId" = NEW."paymentId" AND a."reversedAt" IS NULL;
  IF pay_allocated > pay_amount THEN
    RAISE EXCEPTION 'INV-14: allocations (%) exceed payment amount (%)', pay_allocated, pay_amount
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER payment_allocation_sums
  AFTER INSERT OR UPDATE ON "payment_allocation"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION fos_check_allocation_sums();

-- ─────────────────────────────────────────────────────────────
-- Audit log is append-only (workspace cascade excepted).
-- ─────────────────────────────────────────────────────────────

CREATE FUNCTION fos_guard_audit() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Audit events are append-only' USING ERRCODE = 'check_violation';
  END IF;
  IF pg_trigger_depth() <= 1 THEN
    RAISE EXCEPTION 'Audit events are append-only' USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_event_guard BEFORE UPDATE OR DELETE ON "audit_event"
  FOR EACH ROW EXECUTE FUNCTION fos_guard_audit();
