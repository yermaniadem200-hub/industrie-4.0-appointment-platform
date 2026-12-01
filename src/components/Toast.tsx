import { useEffect, useState } from "react";
import { Toaster as SonnerToaster } from "sonner";
import { unlockChime } from "@/lib/chime";

export { toast } from "sonner";

export function Toaster() {
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setTheme(root.classList.contains("dark") ? "dark" : "light");
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    const unlock = () => unlockChime();
    window.addEventListener("pointerdown", unlock);
    return () => {
      observer.disconnect();
      window.removeEventListener("pointerdown", unlock);
    };
  }, []);

  return (
    <SonnerToaster
      position="bottom-right"
      duration={4500}
      closeButton
      expand
      richColors
      theme={theme}
      offset={16}
      gap={10}
      visibleToasts={4}
      toastOptions={{
        closeButton: true,
        duration: 4500,
        classNames: {
          toast: "border border-border shadow-lg",
          description: "text-muted-foreground",
          closeButton: "border-border bg-background text-foreground",
        },
      }}
    />
  );
}
