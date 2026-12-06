// Server-side invoice PDF (INVOICE-007). No external service; rendered from the
// same InvoiceDocument model as the preview. Built-in Helvetica covers Latin-1;
// amounts use ISO codes (e.g. "USD 1,234.00") rather than symbols for that reason.
// Wider script support needs bundled fonts (Architecture Q-A6).
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { getCurrency } from "@/shared/currencies";
import { Decimal } from "@/shared/money";
import type { InvoiceDocument, PartyBlock } from "./document";

const styles = StyleSheet.create({
  page: { padding: 40, fontSize: 9.5, fontFamily: "Helvetica", color: "#16181d", lineHeight: 1.4 },
  row: { flexDirection: "row", justifyContent: "space-between" },
  label: { fontSize: 7.5, color: "#8a919d", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 2 },
  bold: { fontFamily: "Helvetica-Bold" },
  title: { fontSize: 20, fontFamily: "Helvetica-Bold", textAlign: "right" },
  muted: { color: "#5f6672" },
  tableHead: { flexDirection: "row", borderBottom: "1 solid #e4e6ea", paddingBottom: 4, marginTop: 18, color: "#5f6672" },
  tableRow: { flexDirection: "row", borderBottom: "0.5 solid #e4e6ea", paddingVertical: 5 },
  cDesc: { flex: 5, paddingRight: 8 },
  cNum: { flex: 1.3, textAlign: "right" },
  cAmt: { flex: 1.8, textAlign: "right" },
  totals: { marginTop: 12, marginLeft: "auto", width: 220 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  watermark: {
    position: "absolute",
    top: 330,
    left: 150,
    fontSize: 72,
    color: "#e4e6ea",
    fontFamily: "Helvetica-Bold",
    transform: "rotate(-30deg)",
  },
  footer: { marginTop: 24, borderTop: "1 solid #e4e6ea", paddingTop: 8 },
});

function money(amount: string, currency: string) {
  const minorUnits = getCurrency(currency).minorUnits;
  const formatted = new Intl.NumberFormat("en-US", { minimumFractionDigits: minorUnits, maximumFractionDigits: minorUnits }).format(
    amount as unknown as number,
  );
  return `${currency} ${formatted}`;
}

function unitPrice(value: string, currency: string) {
  const minorUnits = getCurrency(currency).minorUnits;
  const d = new Decimal(value);
  return d.toFixed(Math.max(minorUnits, d.decimalPlaces()));
}

function date(value: string) {
  return new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${value}T00:00:00Z`),
  );
}

function Party({ title, party }: { title: string; party: PartyBlock }) {
  return (
    <View>
      <Text style={styles.label}>{title}</Text>
      <Text style={styles.bold}>{party.name}</Text>
      {party.secondary ? <Text>{party.secondary}</Text> : null}
      {party.addressLines.map((l, i) => (
        <Text key={i}>{l}</Text>
      ))}
      {party.email ? <Text>{party.email}</Text> : null}
      {party.phone ? <Text>{party.phone}</Text> : null}
      {party.website ? <Text>{party.website}</Text> : null}
      {party.taxIds.map((t, i) => (
        <Text key={i}>
          {t.label}: {t.value}
        </Text>
      ))}
    </View>
  );
}

function InvoicePdf({ doc }: { doc: InvoiceDocument }) {
  const m = (v: string) => money(v, doc.currency);
  return (
    <Document title={doc.number ?? "Draft invoice"} creator="Finance OS" producer="Finance OS">
      <Page size="A4" style={styles.page}>
        {doc.status !== "ISSUED" ? (
          <Text style={styles.watermark} fixed>
            {doc.status === "DRAFT" ? "DRAFT" : "VOID"}
          </Text>
        ) : null}
        <View style={styles.row}>
          <Party title="From" party={doc.business} />
          <View>
            <Text style={styles.title}>Invoice</Text>
            <Text style={[styles.muted, { textAlign: "right" }]}>{doc.number ?? "Draft (no number yet)"}</Text>
            <Text style={{ textAlign: "right", marginTop: 6 }}>Invoice date: {date(doc.invoiceDate)}</Text>
            <Text style={{ textAlign: "right" }}>Due date: {date(doc.dueDate)}</Text>
          </View>
        </View>
        <View style={{ marginTop: 18 }}>
          <Party title="Bill to" party={doc.customer} />
        </View>

        <View style={styles.tableHead}>
          <Text style={styles.cDesc}>Description</Text>
          <Text style={styles.cNum}>Qty</Text>
          <Text style={styles.cAmt}>Unit price</Text>
          <Text style={styles.cAmt}>Amount</Text>
        </View>
        {doc.lines.map((line, i) => (
          <View key={i} style={styles.tableRow} wrap={false}>
            <View style={styles.cDesc}>
              <Text>{line.description}</Text>
              {line.taxes.length ? <Text style={[styles.muted, { fontSize: 8 }]}>{line.taxes.join(", ")}</Text> : null}
            </View>
            <Text style={styles.cNum}>{line.quantity}</Text>
            <Text style={styles.cAmt}>{unitPrice(line.unitPrice, doc.currency)}</Text>
            <Text style={styles.cAmt}>{m(line.lineSubtotal)}</Text>
          </View>
        ))}

        <View style={styles.totals}>
          <View style={styles.totalRow}>
            <Text style={styles.muted}>Subtotal</Text>
            <Text>{m(doc.subtotal)}</Text>
          </View>
          {doc.discountLabel ? (
            <View style={styles.totalRow}>
              <Text style={styles.muted}>{doc.discountLabel}</Text>
              <Text>-{m(doc.discountTotal)}</Text>
            </View>
          ) : null}
          {doc.taxes.map((t, i) => (
            <View key={i} style={styles.totalRow}>
              <Text style={styles.muted}>{t.label}</Text>
              <Text>{m(t.amount)}</Text>
            </View>
          ))}
          <View style={[styles.totalRow, { borderTop: "1 solid #e4e6ea", marginTop: 3, paddingTop: 4 }]}>
            <Text style={styles.bold}>Total</Text>
            <Text style={styles.bold}>{m(doc.total)}</Text>
          </View>
          {doc.amountPaid !== null ? (
            <>
              <View style={styles.totalRow}>
                <Text style={styles.muted}>Paid{doc.asOf ? ` (as of ${date(doc.asOf)})` : ""}</Text>
                <Text>{m(doc.amountPaid)}</Text>
              </View>
              <View style={styles.totalRow}>
                <Text style={styles.bold}>Balance due</Text>
                <Text style={styles.bold}>{m(doc.balanceDue ?? "0")}</Text>
              </View>
            </>
          ) : null}
        </View>

        {doc.paymentInstructions || doc.terms || doc.notes ? (
          <View style={styles.footer}>
            {doc.paymentInstructions ? (
              <View style={{ marginBottom: 6 }}>
                <Text style={styles.bold}>Payment instructions</Text>
                <Text style={styles.muted}>{doc.paymentInstructions}</Text>
              </View>
            ) : null}
            {doc.terms ? (
              <View style={{ marginBottom: 6 }}>
                <Text style={styles.bold}>Terms</Text>
                <Text style={styles.muted}>{doc.terms}</Text>
              </View>
            ) : null}
            {doc.notes ? (
              <View>
                <Text style={styles.bold}>Notes</Text>
                <Text style={styles.muted}>{doc.notes}</Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </Page>
    </Document>
  );
}

export async function renderInvoicePdf(doc: InvoiceDocument): Promise<Buffer> {
  return renderToBuffer(<InvoicePdf doc={doc} />);
}
