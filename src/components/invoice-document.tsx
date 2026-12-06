// HTML rendering of an InvoiceDocument (live preview and detail page).
// Text is rendered through React (escaped); no raw HTML.
import type { InvoiceDocument, PartyBlock } from "@/modules/invoicing/document";
import { formatAmount, formatDate, formatUnitPrice } from "./money";

function Party({ title, party }: { title: string; party: PartyBlock }) {
  return (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-wide text-faint">{title}</p>
      <p className="mt-1 font-semibold">{party.name || "—"}</p>
      {party.secondary ? <p>{party.secondary}</p> : null}
      {party.addressLines.map((l, i) => (
        <p key={i}>{l}</p>
      ))}
      {party.email ? <p>{party.email}</p> : null}
      {party.phone ? <p>{party.phone}</p> : null}
      {party.website ? <p>{party.website}</p> : null}
      {party.taxIds.map((t, i) => (
        <p key={i}>
          {t.label}: {t.value}
        </p>
      ))}
    </div>
  );
}

export function InvoiceDocumentView({ doc }: { doc: InvoiceDocument }) {
  const money = (v: string) => formatAmount(v, doc.currency);
  const price = (v: string) => formatUnitPrice(v, doc.currency);
  return (
    <article className="relative overflow-hidden rounded-lg border border-line bg-white p-6 text-[13px] leading-relaxed text-ink sm:p-8">
      <header className="flex flex-wrap justify-between gap-6">
        <Party title="From" party={doc.business} />
        <div className="text-right">
          {doc.status !== "ISSUED" ? (
            <p className="mb-2 inline-block rounded border-2 border-faint/50 px-2 py-0.5 text-xs font-bold tracking-widest text-faint">
              {doc.status === "DRAFT" ? "DRAFT" : "VOID"}
            </p>
          ) : null}
          <p className="text-2xl font-semibold tracking-tight">Invoice</p>
          <p className="mt-1 text-muted">{doc.number ?? "Number assigned when issued"}</p>
          <dl className="mt-3 grid grid-cols-[auto_auto] justify-end gap-x-4 gap-y-0.5 text-[12px]">
            <dt className="text-muted">Invoice date</dt>
            <dd>{doc.invoiceDate ? formatDate(doc.invoiceDate) : "—"}</dd>
            <dt className="text-muted">Due date</dt>
            <dd>{doc.dueDate ? formatDate(doc.dueDate) : "—"}</dd>
            <dt className="text-muted">Currency</dt>
            <dd>{doc.currency}</dd>
          </dl>
        </div>
      </header>
      <div className="mt-6">
        <Party title="Bill to" party={doc.customer} />
      </div>
      <table className="mt-6 w-full text-[12px]">
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th className="py-2 font-medium">Description</th>
            <th className="py-2 text-right font-medium">Qty</th>
            <th className="py-2 text-right font-medium">Unit price</th>
            <th className="py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((line, i) => (
            <tr key={i} className="border-b border-line/70 align-top">
              <td className="py-2 pr-3">
                <p className="whitespace-pre-wrap">{line.description}</p>
                {line.taxes.length ? <p className="text-[11px] text-faint">{line.taxes.join(", ")}</p> : null}
              </td>
              <td className="tabular py-2 text-right">{line.quantity}</td>
              <td className="tabular py-2 text-right">{price(line.unitPrice)}</td>
              <td className="tabular py-2 text-right">{money(line.lineSubtotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="tabular mt-4 ml-auto grid max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1">
        <dt className="text-muted">Subtotal</dt>
        <dd className="text-right">{money(doc.subtotal)}</dd>
        {doc.discountLabel ? (
          <>
            <dt className="text-muted">{doc.discountLabel}</dt>
            <dd className="text-right">−{money(doc.discountTotal)}</dd>
          </>
        ) : null}
        {doc.taxes.map((t, i) => (
          <div key={i} className="contents">
            <dt className="text-muted">{t.label}</dt>
            <dd className="text-right">{money(t.amount)}</dd>
          </div>
        ))}
        <dt className="border-t border-line pt-1.5 font-semibold">Total</dt>
        <dd className="border-t border-line pt-1.5 text-right font-semibold">{money(doc.total)}</dd>
        {doc.amountPaid !== null ? (
          <>
            <dt className="text-muted">Paid{doc.asOf ? ` (as of ${formatDate(doc.asOf)})` : ""}</dt>
            <dd className="text-right">{money(doc.amountPaid)}</dd>
            <dt className="font-semibold">Balance due</dt>
            <dd className="text-right font-semibold">{money(doc.balanceDue ?? "0")}</dd>
          </>
        ) : null}
      </dl>
      {doc.notes || doc.terms || doc.paymentInstructions ? (
        <footer className="mt-8 space-y-3 border-t border-line pt-4 text-[12px]">
          {doc.paymentInstructions ? (
            <div>
              <p className="font-medium">Payment instructions</p>
              <p className="whitespace-pre-wrap text-muted">{doc.paymentInstructions}</p>
            </div>
          ) : null}
          {doc.terms ? (
            <div>
              <p className="font-medium">Terms</p>
              <p className="whitespace-pre-wrap text-muted">{doc.terms}</p>
            </div>
          ) : null}
          {doc.notes ? (
            <div>
              <p className="font-medium">Notes</p>
              <p className="whitespace-pre-wrap text-muted">{doc.notes}</p>
            </div>
          ) : null}
        </footer>
      ) : null}
    </article>
  );
}
