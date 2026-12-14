"use client";

import Icon from "@/components/icons/Icon";

// The only client code on /cv: the browser's own print dialog also saves a PDF.
export default function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="btn btn-primary shrink-0 print:hidden"
    >
      Print / Save PDF
      <Icon name="file-description" className="size-[18px]" />
    </button>
  );
}
