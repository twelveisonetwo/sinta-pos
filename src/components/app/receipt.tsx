import { formatBHD } from "@/lib/money";
import { formatDateTime } from "@/lib/format";
import type { AppSettings, SaleStatus } from "@/lib/types";

export interface ReceiptData {
  business: AppSettings["business"];
  taxLabel: string;
  receiptNumber: string;
  createdAt: string;
  cashier: string;
  student: { name: string | null; grade: string | null; section: string | null };
  items: { name: string; quantity: number; unitPrice: number; lineTotal: number }[];
  subtotal: number;
  discount: number;
  tax: number;
  taxInclusive: boolean;
  total: number;
  received: number;
  change: number;
  status: SaleStatus;
  refunded: number;
}

/** 80mm-style receipt. Prints on its own (everything else is hidden when printing). */
export function Receipt({ data }: { data: ReceiptData }) {
  return (
    <div className="receipt mx-auto w-full max-w-[380px] rounded-lg border bg-white p-6 font-mono text-[13px] leading-relaxed text-black shadow-sm print:max-w-[76mm] print:rounded-none print:border-0 print:p-0 print:shadow-none">
      <div className="text-center">
        <p className="text-base font-bold">{data.business.name}</p>
        {data.business.address && <p>{data.business.address}</p>}
        {data.business.phone && <p>Tel: {data.business.phone}</p>}
        {data.business.vat_number && <p>VAT No: {data.business.vat_number}</p>}
      </div>
      <Divider />
      <Row l="Receipt" r={data.receiptNumber} />
      <Row l="Date" r={formatDateTime(data.createdAt)} />
      <Row l="Cashier" r={data.cashier} />
      {data.student.name && <Row l="Student" r={data.student.name} />}
      {data.student.grade && <Row l="Grade / Sec" r={`${data.student.grade} / ${data.student.section ?? ""}`} />}
      <Divider />
      {data.items.map((i, idx) => (
        <div key={idx} className="mb-1">
          <p className="font-semibold">{i.name}</p>
          <Row l={`  ${i.quantity} x ${formatBHD(i.unitPrice, { prefix: false })}`} r={formatBHD(i.lineTotal, { prefix: false })} />
        </div>
      ))}
      <Divider />
      <Row l="Subtotal" r={formatBHD(data.subtotal)} />
      {data.discount > 0 && <Row l="Discount" r={`-${formatBHD(data.discount)}`} />}
      {data.tax > 0 && <Row l={`${data.taxLabel}${data.taxInclusive ? " (incl.)" : ""}`} r={formatBHD(data.tax)} />}
      <div className="my-1 flex justify-between text-base font-bold"><span>TOTAL</span><span>{formatBHD(data.total)}</span></div>
      <Row l="Cash received" r={formatBHD(data.received)} />
      <Row l="Change" r={formatBHD(data.change)} />
      {data.status !== "completed" && (
        <>
          <Divider />
          <p className="text-center font-bold uppercase">
            {data.status === "voided" ? "*** Cancelled ***" : `Refunded ${formatBHD(data.refunded)}`}
          </p>
        </>
      )}
      <Divider />
      <p className="text-center">{data.business.receipt_footer}</p>
    </div>
  );
}

function Row({ l, r }: { l: string; r: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="whitespace-pre">{l}</span>
      <span className="text-right">{r}</span>
    </div>
  );
}

function Divider() {
  return <div className="my-2 border-t border-dashed border-black/40" />;
}
