import { Link } from "@tanstack/react-router";

import { CREATOR_CREDIT, PRODUCT_CATEGORY, PRODUCT_NAME } from "@/lib/product";

// Quiet credit line under every signed-in page.
export function AppFooter() {
  return (
    <footer className="flex flex-col gap-1 border-t px-4 py-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-8">
      <Link to="/about" className="hover:text-foreground">
        <span className="font-medium text-foreground/80">{PRODUCT_NAME}</span> — {PRODUCT_CATEGORY}
      </Link>
      <span>{CREATOR_CREDIT}</span>
    </footer>
  );
}
