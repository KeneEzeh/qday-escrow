/** Matches `Escrow.InvoiceStatus` in contracts/src/Escrow.sol. */
export const invoiceStatus = {
  None: 0,
  Created: 1,
  Paid: 2,
  Released: 3,
  Refunded: 4,
  Disputed: 5,
  Expired: 6,
} as const;

export type InvoiceStatus = (typeof invoiceStatus)[keyof typeof invoiceStatus];

export const invoiceStatusLabel: Record<InvoiceStatus, string> = {
  [invoiceStatus.None]: "None",
  [invoiceStatus.Created]: "Created",
  [invoiceStatus.Paid]: "Paid",
  [invoiceStatus.Released]: "Released",
  [invoiceStatus.Refunded]: "Refunded",
  [invoiceStatus.Disputed]: "Disputed",
  [invoiceStatus.Expired]: "Expired",
};

export function describeInvoiceStatus(status: number): {
  known: boolean;
  value: number;
  label: string;
} {
  if (
    status === invoiceStatus.None ||
    status === invoiceStatus.Created ||
    status === invoiceStatus.Paid ||
    status === invoiceStatus.Released ||
    status === invoiceStatus.Refunded ||
    status === invoiceStatus.Disputed ||
    status === invoiceStatus.Expired
  ) {
    return {
      known: true,
      value: status,
      label: invoiceStatusLabel[status],
    };
  }
  return {
    known: false,
    value: status,
    label: `Unknown (${status})`,
  };
}
