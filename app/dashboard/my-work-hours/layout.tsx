import CoachOnlyGate from "@/app/dashboard/_components/CoachOnlyGate";

export default function MyWorkHoursLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <CoachOnlyGate>{children}</CoachOnlyGate>;
}
