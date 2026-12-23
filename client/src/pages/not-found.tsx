import { Button } from "@/components/ui/button";
import { ArrowLeft, Home } from "lucide-react";
import { useLocation } from "wouter";
import { navigateBack } from "@/lib/navigation";

export default function NotFound() {
  const [, setLocation] = useLocation();

  const handleBack = () => {
    navigateBack(setLocation, "/");
  };

  return (
    <main
      className="min-h-screen w-full flex items-center justify-center bg-[#07152f] px-6 py-12 text-white"
      data-testid="page-not-found"
    >
      <section className="w-full max-w-md text-center">
        <div className="mx-auto mb-7 h-px w-12 bg-blue-500/70" />

        <p className="text-xs font-medium uppercase tracking-[0.24em] text-white/40">
          Yearbuk
        </p>

        <h1
          className="mt-5 text-7xl font-semibold leading-none tracking-tight text-white"
          data-testid="text-404"
        >
          404
        </h1>

        <h2
          className="mt-5 text-xl font-medium tracking-tight text-white"
          data-testid="text-title"
        >
          Page not found
        </h2>

        <p
          className="mx-auto mt-3 max-w-sm text-sm leading-6 text-white/55"
          data-testid="text-description"
        >
          This page may have moved, or the link may be incorrect.
        </p>

        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Button
            type="button"
            onClick={handleBack}
            variant="outline"
            className="h-10 border-white/15 bg-transparent px-4 text-white hover:bg-white/5 hover:text-white"
            data-testid="button-back"
          >
            <ArrowLeft className="mr-2 h-4 w-4" />
            Go back
          </Button>

          <Button
            type="button"
            onClick={() => setLocation("/")}
            className="h-10 bg-blue-600 px-4 text-white hover:bg-blue-700"
            data-testid="button-home"
          >
            <Home className="mr-2 h-4 w-4" />
            Go to homepage
          </Button>
        </div>
      </section>
    </main>
  );
}
