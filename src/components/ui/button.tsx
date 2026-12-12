import { Button as Primitive } from "@ui-sdk/react/button";
import type { ComponentProps } from "react";

export function Button({
  className = "",
  ...props
}: ComponentProps<typeof Primitive>) {
  return (
    <Primitive
      className={`inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 font-medium disabled:opacity-50 ${className}`}
      {...props}
    />
  );
}
