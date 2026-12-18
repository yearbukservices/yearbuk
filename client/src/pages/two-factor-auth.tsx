import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Loader2, Shield, Mail } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import logoImage from "@assets/logo_background_null.png";

export default function TwoFactorAuthPage() {
  const [, setLocation] = useLocation();
  const [code, setCode] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [userId, setUserId] = useState("");
  const [maskedEmail, setMaskedEmail] = useState("");

  useEffect(() => {
    // Get userId from session storage (set during login)
    const pendingUserId = sessionStorage.getItem("pending2FAUserId");
    const email = sessionStorage.getItem("pending2FAEmail");
    
    if (!pendingUserId || !email) {
      setLocation("/login");
      return;
    }
    
    setUserId(pendingUserId);
    setMaskedEmail(maskEmail(email));
  }, [setLocation]);

  useEffect(() => {
    if (cooldownSeconds > 0) {
      const timer = setTimeout(() => setCooldownSeconds(cooldownSeconds - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [cooldownSeconds]);

  const maskEmail = (email: string): string => {
    const [local, domain] = email.split("@");
    if (local.length <= 2) {
      return `${local[0]}******@${domain}`;
    }
    return `${local.substring(0, 2)}******${local[local.length - 1]}@${domain}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");
    setSuccess("");

    try {
      const response = await apiRequest("POST", "/api/auth/verify-2fa", {
        userId,
        code: code.trim(),
      });

      const data = await response.json();
      
      const pendingRedirectTo = sessionStorage.getItem("pending2FARedirectTo") || data.redirectTo || "/super-admin";

      // Clear session storage
      sessionStorage.removeItem("pending2FAUserId");
      sessionStorage.removeItem("pending2FAEmail");
      sessionStorage.removeItem("pending2FARedirectTo");
      
      // Clear any existing user data before storing new user
      localStorage.removeItem("user");
      localStorage.removeItem("superAdminToken");
      localStorage.removeItem("authToken");
      
      // Store user data in localStorage
      localStorage.setItem("user", JSON.stringify(data.user));
      if (data.authToken) localStorage.setItem("authToken", data.authToken);
      if (data.user.userType === "super_admin" || data.user.role === "super_admin") {
        localStorage.setItem("superAdminToken", data.user.id);
      }
      
      // Dispatch custom event to notify CurrencyContext of user change
      window.dispatchEvent(new Event('userChanged'));

      setSuccess("Verification successful! Redirecting...");
      setTimeout(() => {
        setLocation(pendingRedirectTo);
      }, 1000);
    } catch (error: any) {
      const errorText = await error.response?.text();
      let errorData;
      try {
        errorData = errorText ? JSON.parse(errorText) : {};
      } catch {
        errorData = {};
      }
      setError(errorData.message || "Invalid verification code. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendCode = async () => {
    setIsResending(true);
    setError("");
    setSuccess("");

    try {
      const response = await apiRequest("POST", "/api/auth/resend-2fa", {
        userId,
      });

      const data = await response.json();
      setSuccess("A new verification code has been sent to your email.");
      setCooldownSeconds(50); // 50-second cooldown
      setCode(""); // Clear the code field
    } catch (error: any) {
      const errorText = await error.response?.text();
      let errorData;
      try {
        errorData = errorText ? JSON.parse(errorText) : {};
      } catch {
        errorData = {};
      }
      setError(errorData.message || "Failed to resend code. Please try again.");
    } finally {
      setIsResending(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#07152f] flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <img src={logoImage} alt="Yearbuk" className="h-14 w-auto" />
        </div>

        <section className="rounded-xl border border-white/10 bg-slate-950/40 px-6 py-8 shadow-none">
          <div className="mb-7 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-blue-400/20 bg-blue-400/10">
              <Shield className="h-6 w-6 text-blue-300" />
            </div>
            <h2 className="text-2xl font-semibold text-white">Verify your identity</h2>
            <p className="mt-2 text-sm leading-relaxed text-white/60">
              Enter the 6-digit code sent to
            </p>
            <p className="mt-1 font-medium text-white">{maskedEmail}</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="code" className="text-sm font-medium text-white/80">
                Verification code
              </Label>
              <Input
                id="code"
                data-testid="input-2fa-code"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\\D/g, "").slice(0, 6))}
                placeholder="Enter 6-digit code"
                maxLength={6}
                required
                className="h-12 border-white/15 bg-white/[0.05] text-center text-2xl tracking-[0.35em] text-white placeholder:text-white/30 focus-visible:ring-blue-500"
                autoFocus
              />
              <p className="text-xs text-white/45">Code expires in 5 minutes.</p>
            </div>

            {error && (
              <Alert variant="destructive" data-testid="alert-error" className="border-red-400/20 bg-red-500/[0.08] text-red-200">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            {success && (
              <Alert className="border-emerald-400/20 bg-emerald-500/[0.08] text-emerald-200" data-testid="alert-success">
                <AlertDescription>{success}</AlertDescription>
              </Alert>
            )}

            <Button
              type="submit"
              data-testid="button-verify-2fa"
              className="w-full bg-blue-600 text-white hover:bg-blue-500"
              disabled={isLoading || code.length !== 6}
            >
              {isLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Verifying...
                </>
              ) : (
                "Verify code"
              )}
            </Button>

            <div className="text-center">
              <Button
                type="button"
                data-testid="button-resend-2fa"
                variant="link"
                onClick={handleResendCode}
                disabled={isResending || cooldownSeconds > 0}
                className="text-blue-300 hover:text-blue-200 disabled:text-white/30"
              >
                {isResending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Resending...
                  </>
                ) : cooldownSeconds > 0 ? (
                  `Resend code (${cooldownSeconds}s)`
                ) : (
                  "Resend code"
                )}
              </Button>
            </div>

            <div className="border-t border-white/10 pt-3 text-center">
              <Button
                type="button"
                data-testid="link-back-to-login"
                variant="link"
                onClick={() => {
                  sessionStorage.removeItem("pending2FAUserId");
                  sessionStorage.removeItem("pending2FAEmail");
                  sessionStorage.removeItem("pending2FARedirectTo");
                  setLocation("/login");
                }}
                className="text-sm text-white/55 hover:text-white"
              >
                Back to login
              </Button>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}
