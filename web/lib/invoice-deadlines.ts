import type { WalletRole } from "./invoice-role";
import { describeInvoiceStatus, invoiceStatus } from "./invoice-status";

export type WindowTiming =
  | { kind: "unavailable"; reason: "block_time_unavailable" }
  | { kind: "open" }
  | { kind: "closed" };

export function paymentDeadline(
  createdAt: bigint,
  paymentWindow: bigint,
): bigint {
  return createdAt + paymentWindow;
}

export function confirmDeadline(paidAt: bigint, confirmWindow: bigint): bigint {
  return paidAt + confirmWindow;
}

/** Matches Solidity: pay if `timestamp < deadline`; expire if `timestamp >= deadline`. */
export function windowTiming(
  now: bigint | undefined,
  deadline: bigint,
): WindowTiming {
  if (now === undefined) {
    return { kind: "unavailable", reason: "block_time_unavailable" };
  }
  return now < deadline ? { kind: "open" } : { kind: "closed" };
}

export type HypotheticalAction = {
  id: string;
  label: string;
  available: boolean;
  detail: string;
};

export function hypotheticalActions(input: {
  status: number;
  role: WalletRole;
  payment: WindowTiming;
  confirmation: WindowTiming | undefined;
}): HypotheticalAction[] {
  const { status, role, payment, confirmation } = input;
  if (!describeInvoiceStatus(status).known) {
    return [];
  }

  const timeNote = (timing: WindowTiming, openText: string, closedText: string) => {
    if (timing.kind === "unavailable") {
      return "Aevum block time is unavailable; cannot evaluate the deadline.";
    }
    return timing.kind === "open" ? openText : closedText;
  };

  if (status === invoiceStatus.Created) {
    return [
      {
        id: "payInvoice",
        label: "Pay invoice",
        available:
          role === "buyer" && payment.kind === "open",
        detail:
          role !== "buyer"
            ? "Only the buyer can pay."
            : timeNote(
                payment,
                "Payment window is open (`timestamp < createdAt + paymentWindow`).",
                "Payment window is closed (`timestamp >= createdAt + paymentWindow`).",
              ),
      },
      {
        id: "expireInvoice",
        label: "Expire invoice",
        available: payment.kind === "closed",
        detail: timeNote(
          payment,
          "Expiration waits until `timestamp >= createdAt + paymentWindow`. Anyone may call it.",
          "Payment window has closed. Anyone may expire this invoice.",
        ),
      },
    ];
  }

  if (status === invoiceStatus.Paid) {
    const confirm =
      confirmation ??
      ({ kind: "unavailable", reason: "block_time_unavailable" } as const);
    return [
      {
        id: "confirmDelivery",
        label: "Confirm delivery",
        available: role === "buyer",
        detail:
          role !== "buyer"
            ? "Only the buyer can confirm delivery. There is no time gate while status is Paid."
            : "Buyer may confirm at any time while the invoice remains Paid.",
      },
      {
        id: "refundBySeller",
        label: "Seller refund",
        available: role === "seller" && confirm.kind === "open",
        detail:
          role !== "seller"
            ? "Only the seller can refund."
            : timeNote(
                confirm,
                "Confirmation window is open (`timestamp < paidAt + confirmWindow`).",
                "Confirmation window is closed; seller refund is not permitted.",
              ),
      },
      {
        id: "raiseDispute",
        label: "Raise dispute",
        available:
          (role === "buyer" || role === "seller") && confirm.kind === "open",
        detail:
          role !== "buyer" && role !== "seller"
            ? "Only the buyer or seller can raise a dispute."
            : timeNote(
                confirm,
                "Confirmation window is open (`timestamp < paidAt + confirmWindow`).",
                "Confirmation window is closed; disputes are not permitted.",
              ),
      },
      {
        id: "claimRelease",
        label: "Claim release",
        available: role === "seller" && confirm.kind === "closed",
        detail:
          role !== "seller"
            ? "Only the seller can claim after the confirmation window."
            : timeNote(
                confirm,
                "Claim opens at `timestamp >= paidAt + confirmWindow`. Timeout is not proof of delivery.",
                "Confirmation window has closed. Seller may claim release.",
              ),
      },
    ];
  }

  if (status === invoiceStatus.Disputed) {
    return [
      {
        id: "resolveDispute",
        label: "Resolve dispute",
        available: role === "resolver",
        detail:
          role !== "resolver"
            ? "Only the designated resolver can pay out a disputed invoice."
            : "Resolver may send the full amount to the seller or the buyer.",
      },
    ];
  }

  return [];
}
