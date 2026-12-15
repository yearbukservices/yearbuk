import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Camera, ChevronLeft, ChevronRight, BookOpen, Users, Shield, ArrowUpRight } from "lucide-react";
import { PrivacyPolicyDialog } from "@/components/PrivacyPolicyDialog";
import { TermsOfServiceDialog } from "@/components/TermsOfServiceDialog";
import logoImage from "@assets/logo_background_null.png";
import { FaXTwitter, FaInstagram } from "react-icons/fa6";

export default function HomePage() {
  const [, setLocation] = useLocation();
  const [privacyPolicyOpen, setPrivacyPolicyOpen] = useState(false);
  const [termsOfServiceOpen, setTermsOfServiceOpen] = useState(false);
  const [activeFeature, setActiveFeature] = useState(0);

  const features = [
    { icon: BookOpen, title: "Digital Yearbooks", description: "Beautiful, interactive school memories, all in one place." },
    { icon: Users, title: "Alumni Network", description: "Reconnect and stay connected with classmates worldwide." },
    { icon: Camera, title: "Memory Discovery", description: "Explore, share, and upload moments from school life." },
    { icon: Shield, title: "Safe & Secure", description: "A protected space for your school community and its memories." },
  ];

  useEffect(() => {
    const interval = window.setInterval(() => {
      setActiveFeature((current) => (current + 1) % features.length);
    }, 5000);
    return () => window.clearInterval(interval);
  }, []);

  const ActiveFeatureIcon = features[activeFeature].icon;

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-[#07152f] text-white">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-40 -top-48 h-[26rem] w-[26rem] rounded-full bg-blue-500/[0.08] blur-3xl" />
        <div className="absolute -bottom-56 -right-32 h-[30rem] w-[30rem] rounded-full bg-sky-400/[0.06] blur-3xl" />
      </div>

      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#07152f]/90 pt-[env(safe-area-inset-top)] shadow-lg shadow-black/10 backdrop-blur-xl">
        <div className="mx-auto flex h-[76px] w-full max-w-screen-2xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => setLocation("/home")}
            className="flex min-w-0 items-center gap-3 transition-opacity hover:opacity-80"
            data-testid="link-logo-home"
          >
            <img src={logoImage} alt="Yearbuk logo" className="h-10 w-10 rounded-xl object-cover sm:h-11 sm:w-11" />
            <span className="text-xl font-semibold tracking-tight sm:text-2xl">Yearbuk</span>
          </button>

          <nav className="flex shrink-0 items-center gap-2 sm:gap-3" aria-label="Main navigation">
            <Button
              type="button"
              variant="outline"
              onClick={() => setLocation("/login")}
              className="h-10 border-white/15 bg-white/[0.045] px-4 text-sm text-white hover:border-white/25 hover:bg-white/10"
              data-testid="button-home-login"
            >
              Login
            </Button>
            <Button
              type="button"
              onClick={() => setLocation("/signup")}
              className="h-10 border border-blue-400/20 bg-blue-600 px-4 text-sm font-semibold text-white shadow-lg shadow-blue-950/30 hover:bg-blue-500"
              data-testid="button-home-signup"
            >
              Sign Up <ArrowUpRight className="ml-1.5 h-4 w-4" />
            </Button>
          </nav>
        </div>
      </header>

      <main className="relative z-10 flex flex-1 items-center px-4 py-12 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div className="mx-auto grid w-full max-w-6xl items-center gap-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(360px,0.95fr)] lg:gap-16">
          <section className="mx-auto w-full max-w-2xl text-center lg:mx-0 lg:text-left">
            <div className="mb-7 flex justify-center lg:justify-start">
              <div className="relative rounded-[2rem] border border-white/10 bg-white/[0.045] p-2 shadow-2xl shadow-black/20 backdrop-blur-sm">
                <img
                  src={logoImage}
                  alt="Yearbuk"
                  className="h-24 w-24 rounded-[1.5rem] object-cover sm:h-28 sm:w-28"
                />
              </div>
            </div>

            <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.24em] text-blue-200/70">
              Your memories. Your people. Your story.
            </p>
            <h1 className="text-4xl font-semibold leading-[1.12] tracking-tight text-white sm:text-5xl lg:text-6xl">
              Where school memories
              <span className="mt-1 block text-blue-200">live forever.</span>
            </h1>
            <p className="mx-auto mt-6 max-w-xl text-base leading-7 text-blue-100/65 sm:text-lg sm:leading-8 lg:mx-0">
              Revisit the moments that made your school years unforgettable.
              Explore digital yearbooks, share memories, and reconnect with the people who were there.
            </p>

            <div className="mx-auto mt-8 flex w-full max-w-md flex-row gap-3 lg:mx-0">
              <Button
                type="button"
                onClick={() => setLocation("/signup")}
                className="h-12 flex-1 border border-blue-400/20 bg-blue-600 text-sm font-semibold text-white shadow-lg shadow-blue-950/30 hover:bg-blue-500 sm:text-base"
                data-testid="button-get-started"
              >
                Get Started <ArrowUpRight className="ml-2 h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setLocation("/guest-upload")}
                className="h-12 flex-1 border-white/15 bg-white/[0.045] text-sm font-semibold text-white hover:border-white/25 hover:bg-white/10 sm:text-base"
                data-testid="button-upload-memory-hero"
              >
                <Camera className="mr-2 h-4 w-4 shrink-0 text-blue-200" />
                Upload Memory
              </Button>
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-white/40 lg:justify-start">
              <span className="flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-blue-300" /> Keep your school memories together</span>
              <span className="hidden h-1 w-1 rounded-full bg-white/25 sm:block" />
              <span>Reconnect across the years</span>
            </div>
          </section>

          <section className="mx-auto w-full max-w-xl lg:max-w-none" aria-label="Explore Yearbuk features">
            <div className="overflow-hidden rounded-3xl border border-white/10 bg-white/[0.045] shadow-2xl shadow-black/25 backdrop-blur-xl">
              <div className="flex items-center justify-between border-b border-white/10 px-5 py-4 sm:px-6">
                <div>
                  <p className="text-sm font-semibold text-white">A place for every memory</p>
                  <p className="mt-1 text-xs text-blue-100/45">Discover what you can do with Yearbuk</p>
                </div>
                <div className="rounded-xl border border-blue-200/15 bg-blue-400/[0.08] p-2.5 text-blue-200">
                  <BookOpen className="h-5 w-5" />
                </div>
              </div>

              <div className="p-6 sm:p-8">
                <div className="flex min-h-[220px] flex-col justify-center rounded-2xl border border-white/[0.08] bg-[#08162e]/80 px-5 py-7 text-center sm:min-h-[250px] sm:px-8">
                  <div key={activeFeature} className="animate-fade-in-up">
                    <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-blue-200/15 bg-blue-400/[0.09] text-blue-200 shadow-inner shadow-blue-300/5">
                      <ActiveFeatureIcon className="h-8 w-8" />
                    </div>
                    <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-blue-200/55">
                      Discover Yearbuk
                    </p>
                    <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                      {features[activeFeature].title}
                    </h2>
                    <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-blue-100/60 sm:text-base">
                      {features[activeFeature].description}
                    </p>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveFeature((current) => (current - 1 + features.length) % features.length)}
                    className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5 text-white/65 transition hover:border-white/20 hover:bg-white/10 hover:text-white"
                    aria-label="Previous feature"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <div className="flex items-center gap-2">
                    {features.map((feature, index) => (
                      <button
                        key={feature.title}
                        type="button"
                        onClick={() => setActiveFeature(index)}
                        className={`h-1.5 rounded-full transition-all duration-300 ${activeFeature === index ? "w-7 bg-blue-300" : "w-1.5 bg-white/25 hover:bg-white/50"}`}
                        aria-label={`Show ${feature.title}`}
                        aria-current={activeFeature === index ? "true" : undefined}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveFeature((current) => (current + 1) % features.length)}
                    className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5 text-white/65 transition hover:border-white/20 hover:bg-white/10 hover:text-white"
                    aria-label="Next feature"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="border-t border-white/10 px-5 py-3 text-center text-[11px] text-white/35">
                Made for the memories worth keeping.
              </div>
            </div>
          </section>
        </div>
      </main>

      <footer className="relative z-10 border-t border-white/[0.08] bg-[#061329]/50 px-4 py-5 sm:px-6">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-4 sm:flex-row">
          <div className="flex items-center gap-4">
            <a href="https://twitter.com" target="_blank" rel="noopener noreferrer" className="text-white/45 transition hover:text-white" aria-label="Follow Yearbuk on X" data-testid="link-twitter-footer">
              <FaXTwitter className="h-4 w-4" />
            </a>
            <a href="https://instagram.com" target="_blank" rel="noopener noreferrer" className="text-white/45 transition hover:text-white" aria-label="Follow Yearbuk on Instagram" data-testid="link-instagram-footer">
              <FaInstagram className="h-4 w-4" />
            </a>
            <span className="text-xs text-white/30">© {new Date().getFullYear()} Yearbuk</span>
          </div>
          <div className="flex items-center gap-4">
            <button type="button" className="text-xs text-white/45 transition hover:text-white" onClick={() => setPrivacyPolicyOpen(true)} data-testid="button-privacy-policy-footer">Privacy Policy</button>
            <span className="text-white/20">·</span>
            <button type="button" className="text-xs text-white/45 transition hover:text-white" onClick={() => setTermsOfServiceOpen(true)} data-testid="button-terms-of-service-footer">Terms of Service</button>
          </div>
        </div>
      </footer>

      <PrivacyPolicyDialog open={privacyPolicyOpen} onOpenChange={setPrivacyPolicyOpen} />
      <TermsOfServiceDialog open={termsOfServiceOpen} onOpenChange={setTermsOfServiceOpen} />
    </div>
  );
}
