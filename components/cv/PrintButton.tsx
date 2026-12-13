"use client";

import Icon from "@/components/icons/Icon";

// The only client code on /cv: the browser's own print dialog also saves a PDF.
export default function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="press inline-flex min-h-12 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-bCHIPSELECTED px-7 text-[15px] font-semibold text-white dark:text-black print:hidden"
    >
      Print / Save PDF
      <Icon name="file-description" className="size-[18px]" />
    </button>
  );
}
