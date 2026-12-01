import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "rdv-theme";

export function setTheme(theme: "light" | "dark") {
  document.documentElement.classList.toggle("dark", theme === "dark");
  localStorage.setItem(STORAGE_KEY, theme);
}

export function ThemeToggle({ className }: { className?: string }) {
  function toggle() {
    setTheme(document.documentElement.classList.contains("dark") ? "light" : "dark");
  }

  return (
    <button
      type="button"
      onClick={toggle}
      className={cn(
        "flex h-10 w-10 items-center justify-center rounded-full border bg-background text-foreground hover:bg-secondary",
        className,
      )}
    >
      <Sun className="hidden h-[18px] w-[18px] dark:block" aria-hidden="true" />
      <Moon className="h-[18px] w-[18px] dark:hidden" aria-hidden="true" />
      <span className="sr-only dark:hidden">Activer le mode sombre</span>
      <span className="sr-only hidden dark:inline">Activer le mode clair</span>
    </button>
  );
}
