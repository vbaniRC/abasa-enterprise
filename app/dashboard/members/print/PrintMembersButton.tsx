"use client";

export function PrintMembersButton() {
  return (
    <button
      type="button"
      className="rounded-full border border-neutral-300 px-4 py-2 text-sm font-semibold"
      onClick={() => window.print()}
    >
      Print or save PDF
    </button>
  );
}
