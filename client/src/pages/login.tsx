import { useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Loader2, BookOpen, Users, Camera, Shield } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { ForgotPasswordDialog } from "@/components/ForgotPasswordDialog";
import { PrivacyPolicyDialog } from "@/components/PrivacyPolicyDialog";
import { TermsOfServiceDialog } from "@/components/TermsOfServiceDialog";
import logoImage from "@assets/tab_logo_good.png";
import { FaXTwitter, FaInstagram } from "react-icons/fa6";

export default function LoginPage() {
  const [, setLocation] = useLocation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [error, setError] = useState("");
  const [emailNotVerified, setEmailNotVerified] = useState(false);
  const [userEmail, setUserEmail] = useState("");
  const [unverifiedUserId, setUnverifiedUserId] = useState("");
  const [resendSuccess, setResendSuccess] = useState(false);
  const [privacyPolicyOpen, setPrivacyPolicyOpen] = useState(false);
  const [termsOfServiceOpen, setTermsOfServiceOpen] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");
    setEmailNotVerified(false);
    setResendSuccess(false);

    // Do not attach a stale account ID to a fresh login attempt.
    localStorage.removeItem("user");
    localStorage.removeItem("superAdminToken");
    localStorage.removeItem("activeOrganizationId");
    // A new login is a new identity boundary: discard cached data from the
    // account that was previously active in this browser.
    queryClient.clear();

    try {
      const response = await apiRequest("POST", "/api/auth/login", {
        username,
        password,
      });

      const data = await response.json();
      
      // Check if 2FA is required
      if (data.requires2FA) {
        // Store pending 2FA info in session storage
        sessionStorage.setItem("pending2FAUserId", data.userId);
        sessionStorage.setItem("pending2FAEmail", data.email);
        sessionStorage.setItem("pending2FARedirectTo", data.redirectTo || "/");
        setLocation("/two-factor-auth");
        return;
      }
      
      // Clear any existing user data before storing new user
      localStorage.removeItem("user");
      localStorage.removeItem("superAdminToken");
      
      // Store user data in localStorage
      localStorage.setItem("user", JSON.stringify(data.user));
      
      // Dispatch custom event to notify CurrencyContext of user change
      window.dispatchEvent(new Event('userChanged'));

      // Backend handles redirection based on user role
      if (data.redirectTo) {
        if (data.user.userType === "super_admin" || data.user.role === "super_admin") {
          localStorage.setItem("superAdminToken", data.user.id);
        }
        setLocation(data.redirectTo);
      }
    } catch (error: any) {
      const errorText = await error.response?.text();
      let errorData;
      try {
        errorData = errorText ? JSON.parse(errorText) : {};
      } catch {
        errorData = {};
      }

      // Handle email verification redirect
      if (errorData.emailNotVerified && errorData.redirectTo && errorData.email && errorData.userId) {
        // Pass email and userId as URL params to persist across page refreshes
        setUnverifiedUserId(errorData.userId);
        const params = new URLSearchParams({
          email: errorData.email,
          userId: errorData.userId
        });
        setLocation(`${errorData.redirectTo}?${params.toString()}`);
        return;
      }

      // Handle pending approval redirect
      if (errorData.pendingApproval && errorData.redirectTo) {
        setLocation(errorData.redirectTo);
        return;
      }

      setError(errorData.message || "Invalid credentials. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendVerification = async () => {
    setIsResending(true);
    setError("");
    setResendSuccess(false);

    try {
      const response = await apiRequest("POST", "/api/resend-verification", {
        userId: unverifiedUserId,
      });

      const data = await response.json();
      setResendSuccess(true);
      setError("");
    } catch (error: any) {
      setError("Failed to resend verification email. Please try again.");
    } finally {
      setIsResending(false);
    }
  };


  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-[#07152f] text-white">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-40 -top-48 h-[26rem] w-[26rem] rounded-full bg-blue-500/[0.08] blur-3xl" />
        <div className="absolute -bottom-56 -right-32 h-[30rem] w-[30rem] rounded-full bg-sky-400/[0.06] blur-3xl" />
      </div>

      <header className="relative z-10 border-b border-white/10 bg-[#07152f]/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
        <div className="mx-auto flex h-[76px] w-full max-w-screen-2xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <button type="button" onClick={() => setLocation("/home")} className="flex items-center gap-3 transition-opacity hover:opacity-80" data-testid="link-logo-login">
            <img src={logoImage} alt="Yearbuk logo" className="h-10 w-10 rounded-xl object-cover sm:h-11 sm:w-11" />
            <span className="text-xl font-semibold tracking-tight sm:text-2xl">Yearbuk</span>
          </button>
          <Button type="button" variant="outline" onClick={() => setLocation("/home")} className="h-9 border-white/15 bg-white/[0.04] px-3 text-xs text-white hover:bg-white/10 sm:px-4 sm:text-sm">
            Back to home
          </Button>
        </div>
      </header>

      <main className="relative z-10 flex flex-1 items-center px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <div className="mx-auto grid w-full max-w-5xl items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(390px,0.9fr)] lg:gap-14">
          <section className="hidden lg:block">
            <div className="mb-8 flex items-center gap-4">
              <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-2.5 shadow-xl shadow-black/20">
                <img src={logoImage} alt="" className="h-16 w-16 rounded-xl object-cover" />
              </div>
              <div>
                <p className="text-2xl font-semibold tracking-tight text-white">Yearbuk</p>
                <p className="mt-1 text-sm text-blue-100/55">Where School Memories Live Forever</p>
              </div>
            </div>

            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-200/65">Welcome back</p>
            <h1 className="max-w-lg text-4xl font-semibold leading-tight tracking-tight text-white xl:text-5xl">
              Your school memories are right where you left them.
            </h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-blue-100/60">
              Sign in to revisit your yearbooks, reconnect with your community, and keep the memories going.
            </p>

            <div className="mt-9 grid max-w-lg grid-cols-2 gap-3">
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-blue-200/15 bg-blue-400/[0.08] text-blue-200"><BookOpen className="h-5 w-5" /></div>
                <p className="text-sm font-semibold text-white">Digital yearbooks</p>
                <p className="mt-1 text-xs leading-5 text-blue-100/50">Revisit the moments and faces from every year.</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-blue-200/15 bg-blue-400/[0.08] text-blue-200"><Users className="h-5 w-5" /></div>
                <p className="text-sm font-semibold text-white">Your community</p>
                <p className="mt-1 text-xs leading-5 text-blue-100/50">Find classmates and stay connected.</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-blue-200/15 bg-blue-400/[0.08] text-blue-200"><Camera className="h-5 w-5" /></div>
                <p className="text-sm font-semibold text-white">Shared memories</p>
                <p className="mt-1 text-xs leading-5 text-blue-100/50">Keep the best moments together.</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-blue-200/15 bg-blue-400/[0.08] text-blue-200"><Shield className="h-5 w-5" /></div>
                <p className="text-sm font-semibold text-white">A safer space</p>
                <p className="mt-1 text-xs leading-5 text-blue-100/50">Your school community, thoughtfully connected.</p>
              </div>
            </div>
          </section>

          <section className="mx-auto w-full max-w-md">
            <div className="mb-6 text-center lg:hidden">
              <div className="mx-auto mb-3 inline-flex rounded-2xl border border-white/10 bg-white/[0.045] p-2 shadow-xl shadow-black/20">
                <img src={logoImage} alt="Yearbuk logo" className="h-14 w-14 rounded-xl object-cover" />
              </div>
              <p className="text-2xl font-semibold tracking-tight text-white">Yearbuk</p>
              <p className="mt-1 text-xs text-blue-100/55">Where School Memories Live Forever</p>
            </div>

            <div className="rounded-3xl border border-white/10 bg-white/[0.045] p-5 shadow-2xl shadow-black/25 backdrop-blur-xl sm:p-8">
              <div className="mb-7">
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-blue-200/60">Your account</p>
                <h2 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">Welcome back.</h2>
                <p className="mt-2 text-sm leading-6 text-blue-100/55">Sign in to access your Yearbuk account.</p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="username" className="text-xs font-medium text-blue-100/75">Username or email</Label>
                  <Input
                    type="text"
                    id="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                    autoComplete="username"
                    placeholder="Enter your username or email"
                    className="h-12 rounded-xl border border-white/10 bg-[#08162e] px-4 text-sm text-white placeholder:text-white/25 hover:border-white/20 focus-visible:border-blue-300/50 focus-visible:ring-2 focus-visible:ring-blue-400/15"
                    data-testid="input-username"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor="password" className="text-xs font-medium text-blue-100/75">Password</Label>
                    <ForgotPasswordDialog />
                  </div>
                  <Input
                    type="password"
                    id="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    className="h-12 rounded-xl border border-white/10 bg-[#08162e] px-4 text-sm text-white placeholder:text-white/25 hover:border-white/20 focus-visible:border-blue-300/50 focus-visible:ring-2 focus-visible:ring-blue-400/15"
                    data-testid="input-password"
                  />
                </div>

                <Button
                  type="submit"
                  disabled={isLoading}
                  className="h-12 w-full rounded-xl border border-blue-400/20 bg-blue-600 text-sm font-semibold text-white shadow-lg shadow-blue-950/30 transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                  data-testid="button-sign-in"
                >
                  {isLoading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Signing in...</> : "Sign in to Yearbuk"}
                </Button>

                {error && (
                  <Alert variant="destructive" className="border-red-300/20 bg-red-500/10 text-red-100">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}
              </form>

              <div className="mt-6 border-t border-white/10 pt-5 text-center">
                <p className="text-sm text-blue-100/60">
                  Don't have an account?{" "}
                  <button type="button" onClick={() => setLocation("/signup")} className="font-semibold text-blue-200 transition hover:text-white" data-testid="link-signup">
                    Sign up
                  </button>
                </p>
                <div className="mt-4 rounded-2xl border border-white/[0.08] bg-[#08162e]/70 px-4 py-3">
                  <p className="text-xs text-blue-100/50">Want to share a school memory?</p>
                  <Button type="button" variant="outline" onClick={() => setLocation("/guest-upload")} className="mt-3 h-9 border-white/15 bg-white/[0.04] text-xs text-white hover:bg-white/10" data-testid="button-upload-memory">
                    <Camera className="mr-2 h-4 w-4 text-blue-200" /> Upload Memory
                  </Button>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
                <button type="button" className="text-[11px] text-white/40 transition hover:text-white/80" onClick={() => setPrivacyPolicyOpen(true)} data-testid="button-privacy-policy-login">Privacy Policy</button>
                <span className="text-white/20">·</span>
                <button type="button" className="text-[11px] text-white/40 transition hover:text-white/80" onClick={() => setTermsOfServiceOpen(true)} data-testid="button-terms-of-service-login">Terms of Service</button>
              </div>
              <div className="mt-5 flex items-center justify-center gap-4">
                <a href="https://twitter.com" target="_blank" rel="noopener noreferrer" className="text-white/35 transition hover:text-white/80" aria-label="Follow Yearbuk on X" data-testid="link-twitter"><FaXTwitter className="h-4 w-4" /></a>
                <a href="https://instagram.com" target="_blank" rel="noopener noreferrer" className="text-white/35 transition hover:text-white/80" aria-label="Follow Yearbuk on Instagram" data-testid="link-instagram"><FaInstagram className="h-4 w-4" /></a>
              </div>
            </div>
          </section>
        </div>
      </main>

      <footer className="relative z-10 border-t border-white/[0.08] bg-[#061329]/40 px-4 py-4 text-center text-[11px] text-white/30">
        © {new Date().getFullYear()} Yearbuk. Where school memories live forever.
      </footer>

      <PrivacyPolicyDialog open={privacyPolicyOpen} onOpenChange={setPrivacyPolicyOpen} />
      <TermsOfServiceDialog open={termsOfServiceOpen} onOpenChange={setTermsOfServiceOpen} />
    </div>
  );
}
