import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { Component, Suspense, useEffect, type ErrorInfo, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { setUnauthorizedHandler } from "../lib/api";
import { AuthProvider } from "../lib/auth";
import { Toaster } from "../components/Toast";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl text-foreground">404</h1>
        <h2 className="mt-4 text-xl text-foreground">Page introuvable</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          La page demandée n'existe pas ou a été déplacée.
        </p>
        <div className="mt-6">
          <Link to="/" className="btn btn-primary">
            Retour à l'accueil
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl text-foreground">Cette page n'a pas pu se charger</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Une erreur est survenue. Réessayez ou revenez à l'accueil.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="btn btn-primary"
          >
            Réessayer
          </button>
          <a href="/" className="btn btn-outline">
            Accueil
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Prise de rendez-vous par chatbot" },
      {
        name: "description",
        content:
          "Réservez vos rendez-vous auprès de professionnels grâce à un assistant conversationnel.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

const themeBoot = `(function(){try{if(localStorage.getItem("rdv-theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}})()`;

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

type RuntimeErrorBoundaryProps = { children: ReactNode };
type RuntimeErrorBoundaryState = { error: Error | null };

class RuntimeErrorBoundary extends Component<RuntimeErrorBoundaryProps, RuntimeErrorBoundaryState> {
  override state: RuntimeErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): RuntimeErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, _info: ErrorInfo) {
    try {
      reportLovableError(error, { boundary: "runtime_render_boundary" });
    } catch {
      console.error("Failed to report a route rendering error.", error);
    }
  }

  override render() {
    if (this.state.error) {
      return (
        <main className="flex min-h-screen items-center justify-center bg-background px-4">
          <div className="max-w-md text-center" role="alert">
            <h1 className="text-xl text-foreground">Cette page n&apos;a pas pu se charger</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Réessayez ou revenez à l&apos;accueil.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <button onClick={() => window.location.reload()} className="btn btn-primary">
                Réessayer
              </button>
              <Link to="/" className="btn btn-outline">
                Retour à l&apos;accueil
              </Link>
            </div>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  useEffect(() => {
    setUnauthorizedHandler(() => router.navigate({ to: "/connexion" }));
  }, [router]);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Suspense
          fallback={
            <div
              className="flex min-h-screen items-center justify-center text-muted-foreground"
              role="status"
            >
              Chargement de la page…
            </div>
          }
        >
          <RuntimeErrorBoundary key={pathname}>
            <Outlet />
          </RuntimeErrorBoundary>
        </Suspense>
        <Toaster />
      </AuthProvider>
    </QueryClientProvider>
  );
}
