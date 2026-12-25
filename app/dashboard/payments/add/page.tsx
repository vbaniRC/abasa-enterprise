import { redirect } from "next/navigation";

export default function LegacyAddPaymentRedirect() {
  redirect("/dashboard/payments/record");
}
