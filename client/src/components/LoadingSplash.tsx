import { Loader2 } from "lucide-react";
import logoImage from "@assets/logo_background_null.png";

export default function LoadingSplash() {
  return (
    <div
      className="fixed inset-0 z-50 flex min-h-screen items-center justify-center bg-[#07152f] px-6 text-white"
      role="status"
      aria-live="polite"
      aria-label="Loading Yearbuk"
    >
      <div className="flex flex-col items-center gap-5">
        <img
          src={logoImage}
          alt="Yearbuk"
          className="h-20 w-20 object-contain"
        />
        <div className="flex items-center gap-2.5">
          <Loader2 className="h-4 w-4 animate-spin text-blue-400" aria-hidden="true" />
          <span className="text-sm font-medium tracking-wide text-white/70">
            Loading Yearbuk
          </span>
        </div>
      </div>
    </div>
  );
}
