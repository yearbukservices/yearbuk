import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Camera, ChevronLeft, ChevronRight, BookOpen, Users, Shield } from "lucide-react";
import { LoginDialog } from "@/components/LoginDialog";
import { PrivacyPolicyDialog } from "@/components/PrivacyPolicyDialog";
import { TermsOfServiceDialog } from "@/components/TermsOfServiceDialog";
import logoImage from "@assets/logo_background_null.png";
import { FaXTwitter, FaInstagram } from "react-icons/fa6";

export default function HomePage() {
  const [, setLocation] = useLocation();
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
  const [privacyPolicyOpen, setPrivacyPolicyOpen] = useState(false);
  const [termsOfServiceOpen, setTermsOfServiceOpen] = useState(false);\n  const [activeFeature, setActiveFeature] = useState(0);\n\n  const features = [\n    { icon: BookOpen, title: "Digital Yearbooks", description: "Beautiful, interactive school memories, all in one place." },\n    { icon: Users, title: "Alumni Network", description: "Reconnect and stay connected with classmates worldwide." },\n    { icon: Camera, title: "Memory Discovery", description: "Explore, share, and upload moments from school life." },\n    { icon: Shield, title: "Safe & Secure", description: "A protected space for your school community and its memories." },\n  ];\n\n  useEffect(() => {\n    const interval = window.setInterval(() => {\n      setActiveFeature((current) => (current + 1) % features.length);\n    }, 4500);\n    return () => window.clearInterval(interval);\n  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-900 to-indigo-900 flex flex-col relative overflow-hidden">
      {/* Animated Background Pattern */}
      <div className="absolute inset-0 opacity-10">
        <div className="absolute top-0 left-0 w-full h-full">
          <div className="absolute top-20 left-20 w-32 h-32 bg-white rounded-full opacity-5 animate-float"></div>
          <div className="absolute top-60 right-40 w-24 h-24 bg-white rounded-full opacity-5 animate-float-delayed"></div>
          <div className="absolute bottom-40 left-40 w-20 h-20 bg-white rounded-full opacity-5 animate-float"></div>
          <div className="absolute bottom-20 right-20 w-16 h-16 bg-white rounded-full opacity-5 animate-float-delayed"></div>
        </div>
      </div>

      {/* Header */}
      <div className="fixed top-0 left-0 right-0 pt-[env(safe-area-inset-top)] bg-white/10 backdrop-blur-lg border-b border-white/20 shadow-2xl z-30">
        <div className="max-w-7xl mx-auto px-4 h-20 flex items-center justify-between">
          <button 
            onClick={() => setLocation("/home")}
            className="flex items-center space-x-3 hover:opacity-80 transition-opacity"
            data-testid="link-logo-home"
          >
            <img src={logoImage} alt="Yearbuk Logo" className="h-12 w-auto" />
            <span className="text-2xl font-bold text-white">Yearbuk</span>
          </button>
          
          <div className="flex items-center space-x-4">
            <LoginDialog open={loginDialogOpen} onOpenChange={setLoginDialogOpen}>
              <Button 
                variant="outline"
                className="bg-white/20 backdrop-blur-lg border border-white/30 text-white hover:bg-white/30"
                data-testid="button-home-login"
              >
                Login
              </Button>
            </LoginDialog>
            <Button 
              onClick={() => setLocation('/signup')}
              className="bg-gradient-to-r from-blue-500 to-cyan-500 text-white shadow-lg hover:from-blue-600 hover:to-cyan-600 border-0"
              data-testid="button-home-signup"
            >
              Sign Up
            </Button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex items-center justify-center px-4 sm:p-8 relative z-10 pt-24 sm:pt-28">
        <div className="max-w-4xl animate-fade-in-up text-center w-full">
          {/* Main Brand Section */}
          <div className="mb-6">
            <div className="flex items-center justify-center mb-12">
              <div className="relative">
                <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full flex items-center justify-center shadow-2xl overflow-hidden">
                  <img 
                    src={logoImage} 
                    alt="Yearbuk Logo" 
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>
            <h1 className="text-4xl sm:text-5xl md:text-6xl font-bold text-white mb-1 tracking-tight">
              Yearbuk
            </h1>
            <p className="text-lg sm:text-xl md:text-2xl text-blue-100 leading-relaxed mb-5 animate-fade-in-delayed">
              Where School Memories Live Forever
            </p>
            <div className="flex flex-row items-center justify-center gap-2 w-full max-w-sm mx-auto">
              <Button 
                onClick={() => setLocation('/signup')}
                size="sm"
                className="flex-1 min-w-0 h-10 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-semibold text-xs sm:text-sm px-2 sm:px-4 shadow-lg transform hover:scale-105 transition-all duration-200"
                data-testid="button-get-started"
              >
                Get Started
              </Button>
              <Button 
                onClick={() => setLocation('/guest-upload')}
                size="sm"
                variant="outline"
                className="flex-1 min-w-0 h-10 bg-white/10 hover:bg-white/20 text-white border-white/30 hover:border-white/50 transition-all px-2 sm:px-4 text-xs sm:text-sm"
                data-testid="button-upload-memory-hero"
              >
                <Camera className="w-4 h-4 mr-1.5 shrink-0" />
                Upload Memory
              </Button>
            </div>
          </div>

          {/* Rotating Feature Showcase */}
          <div className="relative mx-auto mb-5 w-full max-w-xl px-2" aria-live="polite">
            <div className="flex min-h-[104px] items-center justify-center gap-3 sm:gap-5">
              <button
                type="button"
                onClick={() => setActiveFeature((current) => (current - 1 + features.length) % features.length)}
                className="shrink-0 rounded-full p-2 text-white/60 transition hover:bg-white/10 hover:text-white"
                aria-label="Previous feature"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <div key={activeFeature} className="flex-1 text-center animate-fade-in-up">
                {(() => {
                  const FeatureIcon = features[activeFeature].icon;
                  return <FeatureIcon className="mx-auto mb-2 h-7 w-7 text-blue-200" />;
                })()}
                <h3 className="text-base sm:text-lg font-semibold text-white">{features[activeFeature].title}</h3>
                <p className="mt-1 text-xs sm:text-sm text-blue-200">{features[activeFeature].description}</p>
              </div>
              <button
                type="button"
                onClick={() => setActiveFeature((current) => (current + 1) % features.length)}
                className="shrink-0 rounded-full p-2 text-white/60 transition hover:bg-white/10 hover:text-white"
                aria-label="Next feature"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-1 flex justify-center gap-2">
              {features.map((feature, index) => (
                <button
                  key={feature.title}
                  type="button"
                  onClick={() => setActiveFeature(index)}
                  className={`h-1.5 rounded-full transition-all duration-300 ${activeFeature === index ? "w-6 bg-blue-200" : "w-1.5 bg-white/35 hover:bg-white/60"}`}
                  aria-label={`Show ${feature.title}`}
                  aria-current={activeFeature === index ? "true" : undefined}
                />
              ))}
            </div>
          </div>

          {/* Social Proof */}
          <div className="text-center animate-fade-in-up animation-delay-800">
            <div className="flex items-center justify-center mb-2">
              <div className="flex -space-x-2">
                <div className="w-9 h-9 bg-gradient-to-br from-blue-400 to-purple-500 rounded-full border-2 border-white"></div>
                <div className="w-9 h-9 bg-gradient-to-br from-green-400 to-blue-500 rounded-full border-2 border-white"></div>
                <div className="w-9 h-9 bg-gradient-to-br from-yellow-400 to-orange-500 rounded-full border-2 border-white"></div>
              </div>
            </div>
            <p className="text-blue-200 text-sm animate-fade-in-delayed">
              Trusted by schools worldwide
            </p>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="relative z-10 py-3 text-center">
        <div className="flex justify-center items-center space-x-5 mb-2">
          <a
            href="https://twitter.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-white/70 hover:text-white transition-colors duration-200"
            aria-label="Follow us on X (Twitter)"
            data-testid="link-twitter-footer"
          >
            <FaXTwitter className="w-5 h-5" />
          </a>
          <a
            href="https://instagram.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-white/70 hover:text-white transition-colors duration-200"
            aria-label="Follow us on Instagram"
            data-testid="link-instagram-footer"
          >
            <FaInstagram className="w-5 h-5" />
          </a>
        </div>
        <div className="text-center space-x-4">
          <button
            className="text-xs text-white/70 hover:text-white"
            onClick={() => setPrivacyPolicyOpen(true)}
            data-testid="button-privacy-policy-footer"
          >
            Privacy Policy
          </button>
          <span className="text-white/50">•</span>
          <button
            className="text-xs text-white/70 hover:text-white"
            onClick={() => setTermsOfServiceOpen(true)}
            data-testid="button-terms-of-service-footer"
          >
            Terms of Service
          </button>
        </div>
      </div>
      <PrivacyPolicyDialog open={privacyPolicyOpen} onOpenChange={setPrivacyPolicyOpen} />
      <TermsOfServiceDialog open={termsOfServiceOpen} onOpenChange={setTermsOfServiceOpen} />
    </div>
  );
}
