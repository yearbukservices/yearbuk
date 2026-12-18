import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, Mail, CheckCircle, Clock } from "lucide-react";
import logoImage from "@assets/logo_background_null.png";

export default function EmailVerificationPage() {
  const [, setLocation] = useLocation();
  const [isResending, setIsResending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [cooldownTime, setCooldownTime] = useState(0);
  const [userEmail, setUserEmail] = useState("");
  const [userId, setUserId] = useState("");

  const maskEmail = (email: string) => {
    const [localPart, domain] = email.split("@");
    if (!localPart || !domain) return email;

    const visibleCharacters = localPart.slice(0, 2);
    return `${visibleCharacters}${"*".repeat(Math.max(6, localPart.length - 2))}@${domain}`;
  };

  useEffect(() => {
    // Get user info from URL params (persists across page refreshes)
    const params = new URLSearchParams(window.location.search);
    const emailParam = params.get("email");
    const userIdParam = params.get("userId");

    if (emailParam) setUserEmail(emailParam);
    if (userIdParam) setUserId(userIdParam);
  }, []);

  useEffect(() => {
    // Countdown timer for cooldown
    if (cooldownTime > 0) {
      const timer = setTimeout(() => {
        setCooldownTime(cooldownTime - 1);
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [cooldownTime]);

  const handleResendVerification = async () => {
    if (!userId) {
      setError("User information not found. Please try logging in again.");
      return;
    }

    setIsResending(true);
    setError("");
    setSuccess(false);

    try {
      const response = await apiRequest("POST", "/api/resend-verification", {
        userId,
      });

      const data = await response.json();
      setSuccess(true);
      setCooldownTime(50); // Start 50-second cooldown
    } catch (err: any) {
      const errorText = await err.response?.text();
      let errorData;
      try {
        errorData = errorText ? JSON.parse(errorText) : {};
      } catch {
        errorData = {};
      }

      if (errorData.remainingTime) {
        setCooldownTime(errorData.remainingTime);
        setError(errorData.message);
      } else {
        setError(errorData.message || "Failed to resend verification email. Please try again.");
      }
    } finally {
      setIsResending(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#07152f] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <img
            src={logoImage}
            alt="Yearbuk Logo"
            className="h-16 w-auto"
          />
        </div>

        <Card className="rounded-xl border border-white/15 bg-[#0b1d3a] text-white shadow-none">
          <CardHeader className="space-y-2 text-center">
            <div className="flex justify-center pb-2">
              <div className="rounded-lg border border-white/10 bg-white/[0.05] p-3">
                <Mail className="h-7 w-7 text-blue-400" />
              </div>
            </div>
            <CardTitle className="text-2xl font-semibold text-white">
              Email Verification
            </CardTitle>
            <CardDescription className="text-sm leading-6 text-white/70">
              A verification link was sent to{" "}
              <span className="font-semibold text-blue-300">
                {userEmail ? maskEmail(userEmail) : "your email"}
              </span>.
              <br />
              Please check your inbox to continue.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            {error && (
              <Alert variant="destructive" className="border-red-400/20 bg-red-500/10">
                <AlertDescription className="text-red-200">{error}</AlertDescription>
              </Alert>
            )}

            {success && (
              <Alert className="border-blue-400/20 bg-blue-500/10">
                <CheckCircle className="h-4 w-4 text-blue-400" />
                <AlertDescription className="text-blue-100">
                  Verification email sent successfully. Please check your inbox.
                </AlertDescription>
              </Alert>
            )}

            <div className="space-y-3 pt-2">
              <Button
                onClick={handleResendVerification}
                disabled={isResending || cooldownTime > 0}
                className="h-11 w-full bg-[#2563eb] text-white hover:bg-[#3b82f6]"
                data-testid="button-resend-verification"
              >
                {isResending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Sending...
                  </>
                ) : cooldownTime > 0 ? (
                  <>
                    <Clock className="mr-2 h-4 w-4" />
                    Resend in {cooldownTime}s
                  </>
                ) : (
                  "Resend Verification Link"
                )}
              </Button>

              <div className="text-center">
                <Button
                  variant="link"
                  onClick={() => setLocation("/login")}
                  className="text-blue-300 hover:text-blue-200"
                  data-testid="link-back-to-login"
                >
                  Back to Login
                </Button>
              </div>
            </div>

            <p className="pt-2 text-center text-sm leading-5 text-white/60">
              <strong className="font-medium text-white/80">Tip:</strong>{" "}
              Check your spam folder if you don't see the email.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
