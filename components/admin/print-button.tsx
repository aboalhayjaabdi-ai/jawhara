"use client";

export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="adm-btn-primary"
    >
      Skriv ut
    </button>
  );
}
