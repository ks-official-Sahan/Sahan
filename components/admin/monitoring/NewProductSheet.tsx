"use client";

import { useState } from "react";

import Icon from "@/components/icons/Icon";
import Sheet from "@/components/admin/ui/Sheet";
import { buttonVariants } from "@/components/admin/ui/styles";
import { createProductAction } from "@/lib/actions/monitoring";
import { ProductForm } from "./shared";

/** "New product" opens the form in a Sheet, so the card grid never reflows around it. */
export default function NewProductSheet({ works }: { works: Array<{ id: string; title: string }> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={buttonVariants.small} aria-haspopup="dialog">
        <Icon lucideIconName="Plus" className="size-4" />
        New product
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="New product" description="A Product groups the Monitors for one site or app.">
        {open ? (
          <ProductForm
            action={createProductAction}
            works={works}
            submitLabel="Create product"
            onResult={(state) => {
              if (state.ok) setOpen(false);
            }}
          />
        ) : null}
      </Sheet>
    </>
  );
}
