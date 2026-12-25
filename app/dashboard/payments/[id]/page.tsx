import { redirect } from "next/navigation";

export default function LegacyPaymentEditRedirect() {
  redirect("/dashboard/payments");
}
