import { Suspense } from "react";
import { InvoiceDetail } from "@/components/invoice-detail";

export default async function InvoicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <Suspense>
      <InvoiceDetail rawId={id} />
    </Suspense>
  );
}
