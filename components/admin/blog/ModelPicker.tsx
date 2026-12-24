"use client";

import { useId } from "react";

import { fieldClass } from "@/components/admin/ui/styles";
import type { ModelChoice } from "@sahan-sac/ai-core/adapters";
import type { ChainItem } from "@sahan-sac/ai-core/chain";
import { cn } from "@/lib/utils";

// The model for one post. Null is the blog's Chain. The server rechecks a
// choice (lib/ai/runtime), so this list is only what was usable at page load.

const keyOf = (item: { provider: string; model: string }) => `${item.provider}/${item.model}`;

export default function ModelPicker({
  choices,
  value,
  onChange,
  disabled,
}: {
  choices: readonly ModelChoice[];
  value: ChainItem | null;
  onChange: (value: ChainItem | null) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        Model
      </label>
      <select
        id={id}
        className={cn(fieldClass, "mt-1")}
        value={value ? keyOf(value) : ""}
        onChange={(event) => {
          const choice = choices.find((each) => keyOf(each) === event.target.value);
          onChange(choice ? { provider: choice.provider, model: choice.model } : null);
        }}
        disabled={disabled}
      >
        <option value="">Blog chain (default)</option>
        {choices.map((choice) => (
          <option key={keyOf(choice)} value={keyOf(choice)}>
            {choice.name}
          </option>
        ))}
      </select>
    </div>
  );
}
