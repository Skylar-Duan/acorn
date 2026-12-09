import type { ComponentProps } from "react";

export function Chip({ className = "", ...props }: ComponentProps<"button">) {
  return <button type="button" className={`m-chip ${className}`} {...props} />;
}
