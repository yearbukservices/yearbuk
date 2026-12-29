import { useState, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, GraduationCap, Eye, School, Users, Building, CheckCircle, Loader2, Search } from "lucide-react";
import { z } from "zod";
import { countries, statesByCountry, getCountryByCode, Country, State } from "@/lib/countries";
import { apiRequest } from "@/lib/queryClient";

const signupSchema = z.object({
  userType: z.enum(["viewer", "school"]),
  username: z.string().min(3, "Username must be at least 3 characters"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  confirmPassword: z.string().min(1, "Confirm password is required"),
  firstName: z.string().min(1, "First name is required"),
  middleName: z.string().optional(),
  lastName: z.string().min(1, "Last name is required"),
  dateOfBirth: z.string().min(1, "Date of birth is required"),
  email: z.string().email("Valid email is required"),
  countryCode: z.string().optional(),
  phoneNumber: z.string().optional(),
}).refine((data) => {
  // Phone number validation based on user type
  if (data.userType === "viewer") {
    if (!data.phoneNumber || data.phoneNumber === "") {
      return false;
    }
    return /^\d{10}$/.test(data.phoneNumber);
  }
  // For other user types, if phone is provided, validate format
  if (data.phoneNumber && data.phoneNumber !== "") {
    return /^\d{10}$/.test(data.phoneNumber);
  }
  return true;
}, {
  message: "Phone number is required for user accounts and must be 10 digits",
  path: ["phoneNumber"],
}).refine((data) => {
  return data.password === data.confirmPassword;
}, {
  message: "Passwords must match",
  path: ["confirmPassword"],
});

type SignupForm = z.infer<typeof signupSchema>;

export default function Signup() {
  const [, setLocation] = useLocation();
  const [selectedAccountType, setSelectedAccountType] = useState<string | null>(null);
  const [activeAccountCard, setActiveAccountCard] = useState(0);
  const [carouselPosition, setCarouselPosition] = useState(1);
  const [carouselDragOffset, setCarouselDragOffset] = useState(0);
  const [carouselWidth, setCarouselWidth] = useState(0);
  const [carouselTransitionEnabled, setCarouselTransitionEnabled] = useState(true);
  const accountCardsRef = useRef<HTMLDivElement>(null);
  const carouselPointerStart = useRef<{ x: number; y: number } | null>(null);
  const carouselPointerMoved = useRef(false);
  const suppressAccountCardClick = useRef(false);

  useEffect(() => {
    const el = accountCardsRef.current;
    if (!el) return;
    const updateWidth = () => setCarouselWidth(el.clientWidth);
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const finishCarouselTransition = (event: React.TransitionEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.propertyName !== "transform") return;
    if (carouselPosition !== 0 && carouselPosition !== 3) return;
    setCarouselTransitionEnabled(false);
    setCarouselPosition(carouselPosition === 0 ? 2 : 1);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => setCarouselTransitionEnabled(true));
    });
  };

  const handleCarouselPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    carouselPointerStart.current = { x: event.clientX, y: event.clientY };
    carouselPointerMoved.current = false;
    suppressAccountCardClick.current = false;
    setCarouselDragOffset(0);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleCarouselPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = carouselPointerStart.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) > 5 && Math.abs(dx) > Math.abs(dy)) {
      carouselPointerMoved.current = true;
      suppressAccountCardClick.current = true;
      const width = accountCardsRef.current?.clientWidth || 1;
      setCarouselDragOffset(Math.max(-width * 0.32, Math.min(width * 0.32, dx)));
    }
  };

  const handleCarouselPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = carouselPointerStart.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    carouselPointerStart.current = null;
    setCarouselDragOffset(0);
    if (Math.abs(dx) > 18 && Math.abs(dx) > Math.abs(dy)) {
      const nextPosition = Math.max(0, Math.min(3, carouselPosition + (dx < 0 ? 1 : -1)));
      setCarouselPosition(nextPosition);
      setActiveAccountCard(nextPosition === 0 || nextPosition === 2 ? 1 : 0);
    } else if (carouselPointerMoved.current) {
      suppressAccountCardClick.current = true;
    }
  };
  const { toast } = useToast();
  
  // Phone number state
  const [selectedPhoneCountry, setSelectedPhoneCountry] = useState<Country | null>(null);
  const [phoneCountrySearch, setPhoneCountrySearch] = useState("");
  const [isPhoneCountryOpen, setIsPhoneCountryOpen] = useState(false);
  
  // Ref for phone country dropdown
  const phoneCountryDropdownRef = useRef<HTMLDivElement>(null);

  // Close phone country dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (phoneCountryDropdownRef.current && !phoneCountryDropdownRef.current.contains(event.target as Node)) {
        setIsPhoneCountryOpen(false);
      }
    }
    
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const form = useForm<SignupForm>({
    resolver: zodResolver(signupSchema),
    defaultValues: {
      username: "",
      password: "",
      confirmPassword: "",
      firstName: "",
      middleName: "",
      lastName: "",
      dateOfBirth: "",
      email: "",
      countryCode: "",
      phoneNumber: "",
    },
  });

  const signupMutation = useMutation({
    mutationFn: async (data: SignupForm) => {
      const response = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Signup failed");
      }
      
      return response.json();
    },
    onSuccess: (data) => {
      toast({
        className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Account created successfully!",
        description: "Please verify your email before logging in.",
      });
      
      setLocation(
        `/email-verification?email=${encodeURIComponent(data.user.email)}&userId=${encodeURIComponent(data.user.id)}`
      );
    },
    onError: (error: Error) => {
      toast({
        className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Signup failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: SignupForm) => {
    // Combine country code and phone number if both are provided
    let formattedData = { ...data };
    if (data.countryCode && data.phoneNumber) {
      // Convert to the expected format +countrycodeXXXXXXXXXX
      const countryCodeClean = data.countryCode.replace(/^\+/, ""); // Remove + if present
      formattedData.phoneNumber = `+${countryCodeClean}${data.phoneNumber}`;
    } else if (!data.phoneNumber) {
      formattedData.phoneNumber = "";
    }
    
    // Remove countryCode from the final data as backend expects phoneNumber in the combined format
    delete formattedData.countryCode;
    
    signupMutation.mutate(formattedData);
  };

  if (!selectedAccountType) {
    return (
      <div className="signup-page-enter min-h-screen bg-[#07152f] flex items-center justify-center p-4 relative overflow-hidden">
        <style>{`
          @keyframes signupChoiceIn {
            from { opacity: 0; transform: translate3d(0, 24px, 0) scale(.97); filter: blur(3px); }
            to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); filter: blur(0); }
          }
          @keyframes signupSoftGlow {
            0%, 100% { opacity: .35; transform: scale(.94); }
            50% { opacity: .7; transform: scale(1.08); }
          }
          .account-choice-card { backface-visibility: hidden; }
          .account-choice-card .choice-icon-glow { animation: signupSoftGlow 3.8s ease-in-out infinite; }
          .account-carousel-track { transform: translate3d(var(--carousel-offset, 0px), 0, 0); }
          @media (min-width: 640px) {
            .account-carousel-track { transform: none !important; transition: none !important; }
          }
          .account-carousel::-webkit-scrollbar { display: none; }
          @media (prefers-reduced-motion: reduce) {
            .signup-page-enter *, .account-choice-card .choice-icon-glow { animation: none !important; transition: none !important; }
            .account-carousel { scroll-behavior: auto !important; }
          }
        `}</style>
 
        
        <div className="w-full max-w-2xl space-y-8 relative z-10">
          {/* Header */}
          <div className="text-center">
            <Button
              variant="ghost"
              onClick={() => setLocation("/")}
              className="mb-6 text-white/65 hover:text-white hover:bg-white/[0.06]"
            >
              <ArrowLeft className="w-4 h-4 mr-2" />
              Back to Login
            </Button>
            <h1 className="text-3xl font-semibold tracking-tight text-white mb-2">Create Your Account</h1>
          </div>

          {/* Account Type Selection */}
          <div
            ref={accountCardsRef}
            className="account-carousel overflow-hidden -mx-1 px-1 sm:mx-0 sm:px-0 sm:overflow-visible"
            style={{ touchAction: "pan-y" }}
            onPointerDown={handleCarouselPointerDown}
            onPointerMove={handleCarouselPointerMove}
            onPointerUp={handleCarouselPointerUp}
            onPointerCancel={handleCarouselPointerUp}
            onClickCapture={(event) => {
              if (suppressAccountCardClick.current) {
                event.preventDefault();
                event.stopPropagation();
                suppressAccountCardClick.current = false;
              }
            }}
          >
            <div
              className="account-carousel-track flex gap-4 sm:grid sm:grid-cols-2 sm:gap-6"
              onTransitionEnd={finishCarouselTransition}
              style={{
                "--carousel-offset": `${-carouselPosition * (carouselWidth + 16) + carouselDragOffset}px`,
                transition: carouselTransitionEnabled && carouselDragOffset === 0 ? "transform 320ms cubic-bezier(.22,.75,.25,1)" : "none",
                willChange: "transform",
              } as React.CSSProperties}
            >
              {/* Leading clone: Organization Administrator */}
              <Card aria-hidden="true" className="pointer-events-none relative w-full shrink-0 basis-full snap-center overflow-hidden bg-[#0b1d3a] border border-white/10 shadow-xl shadow-black/20 sm:hidden">
                <CardHeader className="text-center pb-4">
                  <div className="w-14 h-14 bg-blue-500/15 rounded-2xl flex items-center justify-center mx-auto mb-4"><School className="w-7 h-7 text-blue-300" /></div>
                  <CardTitle className="text-xl font-semibold text-white">Organization Administrator</CardTitle>
                  <CardDescription className="text-sm leading-relaxed text-white/65">Register your organization and manage yearbooks and memories</CardDescription>
                </CardHeader>
                <CardContent className="pt-0"><ul className="text-sm text-white/65 space-y-2"><li>• Manage organization profile</li><li>• Approve alumni</li><li>• Upload school memories</li></ul></CardContent>
              </Card>

              {/* User Account */}
              <Card
                style={{ animation: "signupChoiceIn .75s cubic-bezier(.2,.75,.25,1) both" }}
                className="account-choice-card relative w-full shrink-0 basis-full overflow-hidden bg-[#0b1d3a] border border-blue-300/30 shadow-xl shadow-black/20 cursor-pointer transition-all duration-500 hover:bg-white/[0.07] hover:border-blue-300/55 hover:-translate-y-1 sm:w-auto sm:basis-auto"
                onClick={() => { if (!suppressAccountCardClick.current) setLocation("/viewer-signup"); }}
              >
                <CardHeader className="text-center pb-4">
                  <div className="relative w-14 h-14 bg-blue-500/15 rounded-2xl flex items-center justify-center mx-auto mb-4 transition-all duration-500 hover:scale-110 hover:-rotate-3">
                    <span className="absolute -inset-2 rounded-3xl choice-icon-glow bg-blue-400/20 blur-xl" />
                    <Eye className="relative z-10 w-7 h-7 text-blue-300" />
                  </div>
                  <CardTitle className="text-xl font-semibold text-white">User</CardTitle>
                  <CardDescription className="text-sm leading-relaxed text-white/65">Explore yearbooks and memories as a parent, alumnus, or community member</CardDescription>
                </CardHeader>
                <CardContent className="pt-0"><ul className="text-sm text-white/65 space-y-2"><li>• Explore multiple organizations</li><li>• View yearbook memories</li><li>• Access public galleries</li><li>• Cross-year navigation</li></ul></CardContent>
              </Card>

              {/* Organization Registration */}
              <Card
                style={{ animation: "signupChoiceIn .75s cubic-bezier(.2,.75,.25,1) .14s both" }}
                className="account-choice-card relative w-full shrink-0 basis-full overflow-hidden bg-[#0b1d3a] border border-white/10 shadow-xl shadow-black/20 cursor-pointer transition-all duration-500 hover:bg-white/[0.07] hover:border-blue-300/45 hover:-translate-y-1 sm:w-auto sm:basis-auto"
                onClick={() => { if (!suppressAccountCardClick.current) setLocation("/organization-signup"); }}
              >
                <CardHeader className="text-center pb-4">
                  <div className="relative w-14 h-14 bg-blue-500/15 rounded-2xl flex items-center justify-center mx-auto mb-4 transition-all duration-500 hover:scale-110 hover:-rotate-3">
                    <span className="absolute -inset-2 rounded-3xl choice-icon-glow bg-blue-400/20 blur-xl" />
                    <School className="relative z-10 w-7 h-7 text-blue-300" />
                  </div>
                  <CardTitle className="text-xl font-semibold text-white">Organization Administrator</CardTitle>
                  <CardDescription className="text-sm leading-relaxed text-white/65">Register your organization and manage yearbooks and memories</CardDescription>
                </CardHeader>
                <CardContent className="pt-0"><ul className="text-sm text-white/65 space-y-2"><li>• Manage organization profile</li><li>• Approve alumni</li><li>• Upload school memories</li></ul></CardContent>
              </Card>

              {/* Trailing clone: User */}
              <Card aria-hidden="true" className="pointer-events-none relative w-full shrink-0 basis-full overflow-hidden bg-[#0b1d3a] border border-blue-300/25 shadow-xl shadow-black/20 sm:hidden">
                <CardHeader className="text-center pb-4">
                  <div className="w-14 h-14 bg-blue-500/15 rounded-2xl flex items-center justify-center mx-auto mb-4"><Eye className="w-7 h-7 text-blue-300" /></div>
                  <CardTitle className="text-xl font-semibold text-white">User</CardTitle>
                  <CardDescription className="text-sm leading-relaxed text-white/65">Explore yearbooks and memories as a parent, alumnus, or community member</CardDescription>
                </CardHeader>
                <CardContent className="pt-0"><ul className="text-sm text-white/65 space-y-2"><li>• Explore multiple organizations</li><li>• View yearbook memories</li><li>• Access public galleries</li><li>• Cross-year navigation</li></ul></CardContent>
              </Card>
            </div>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1 sm:hidden" aria-label="Account type slides">
            {[0, 1].map((index) => (
              <button key={index} type="button" onClick={() => { setCarouselDragOffset(0); setCarouselPosition(index === 0 ? 1 : 2); setActiveAccountCard(index); }} aria-label={index === 0 ? "Show User account" : "Show Organization Administrator"} aria-current={activeAccountCard === index ? "true" : undefined} className={"h-2 rounded-full transition-all duration-300 " + (activeAccountCard === index ? "w-7 bg-blue-400" : "w-2 bg-white/25 hover:bg-white/45")}>
              </button>
            ))}
          </div>
          <p className="text-center text-xs text-white/40 sm:hidden">Swipe to explore account types</p>
        </div>
      </div>
    );
  }

  return (
    <div className="signup-page-enter min-h-screen bg-gradient-to-br from-slate-900 via-blue-900 to-indigo-900 flex items-center justify-center p-4 relative overflow-hidden">
      <Card className="w-full max-w-md relative z-10 bg-[#0b1d3a] border border-white/10 text-white shadow-2xl shadow-black/40">
        <CardHeader className="text-center">
          <Button
            variant="ghost"
            onClick={() => setSelectedAccountType(null)}
            className="mb-4 text-white/65 hover:text-white hover:bg-white/[0.06] self-start"
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Account Types
          </Button>
          <div className="w-12 h-12 bg-blue-500/15 rounded-2xl flex items-center justify-center mx-auto mb-4">
            {selectedAccountType === "viewer" && <Eye className="text-white text-lg" />}
            {selectedAccountType === "school" && <School className="text-white text-lg" />}
          </div>
          <CardTitle className="text-2xl font-semibold tracking-tight text-white">
            Create {selectedAccountType === "viewer" ? "User" : "Organization Administrator"} Account
          </CardTitle>
          <CardDescription className="text-sm text-blue-100/65">
            Fill in the details below to create your account
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              {/* Username */}
              <FormField
                control={form.control}
                name="username"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-sm font-medium text-white/85">Username *</FormLabel>
                    <FormControl>
                      <Input placeholder="Enter username" className="border-white/15 bg-white/[0.05] text-white placeholder:text-white/35 hover:border-white/25 focus-visible:border-blue-300 focus-visible:ring-2 focus-visible:ring-blue-400/20" {...field} data-testid="input-username" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              {/* Password */}
              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Password *</FormLabel>
                    <FormControl>
                      <Input type="password" placeholder="Enter password" className="border-white/15 bg-white/[0.05] text-white placeholder:text-white/35 hover:border-white/25 focus-visible:border-blue-300 focus-visible:ring-2 focus-visible:ring-blue-400/20" {...field} data-testid="input-password" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              {/* Confirm Password - Required for viewer */}
              {selectedAccountType === "viewer" && (
                <FormField
                  control={form.control}
                  name="confirmPassword"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Confirm Password *</FormLabel>
                      <FormControl>
                        <Input type="password" placeholder="Confirm password" className="border-white/15 bg-white/[0.05] text-white placeholder:text-white/35 hover:border-white/25 focus-visible:border-blue-300 focus-visible:ring-2 focus-visible:ring-blue-400/20" {...field} data-testid="input-confirm-password" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
              
              {/* Personal Information */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="firstName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>First Name *</FormLabel>
                      <FormControl>
                        <Input placeholder="First name" className="border-white/15 bg-white/[0.05] text-white placeholder:text-white/35 hover:border-white/25 focus-visible:border-blue-300 focus-visible:ring-2 focus-visible:ring-blue-400/20" {...field} data-testid="input-first-name" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                
                <FormField
                  control={form.control}
                  name="lastName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Last Name *</FormLabel>
                      <FormControl>
                        <Input placeholder="Last name" className="border-white/15 bg-white/[0.05] text-white placeholder:text-white/35 hover:border-white/25 focus-visible:border-blue-300 focus-visible:ring-2 focus-visible:ring-blue-400/20" {...field} data-testid="input-last-name" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              
              {/* Middle Name (Optional) */}
              <FormField
                control={form.control}
                name="middleName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Middle Name (Optional)</FormLabel>
                    <FormControl>
                      <Input placeholder="Middle name" className="border-white/15 bg-white/[0.05] text-white placeholder:text-white/35 hover:border-white/25 focus-visible:border-blue-300 focus-visible:ring-2 focus-visible:ring-blue-400/20" {...field} data-testid="input-middle-name" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              {/* Date of Birth */}
              <FormField
                control={form.control}
                name="dateOfBirth"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Date of Birth *</FormLabel>
                    <FormControl>
                      <Input 
                        type="date" 
                        className="border-white/15 bg-white/[0.05] text-white hover:border-white/25 focus-visible:border-blue-300 focus-visible:ring-2 focus-visible:ring-blue-400/20"
                        {...field} 
                        max={new Date().toISOString().split('T')[0]}
                        data-testid="input-date-of-birth" 
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              {/* Email */}
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email Address *</FormLabel>
                    <FormControl>
                      <Input type="email" placeholder="Enter email" className="border-white/15 bg-white/[0.05] text-white placeholder:text-white/35 hover:border-white/25 focus-visible:border-blue-300 focus-visible:ring-2 focus-visible:ring-blue-400/20" {...field} data-testid="input-email" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              {/* Phone Number with Country Code */}
              <div className="space-y-2">
                <Label className="text-sm font-medium text-white/85">
                  Phone Number {selectedAccountType === "viewer" ? "*" : "(Optional)"}
                </Label>
                <div className="flex space-x-2">
                  {/* Country Code Dropdown */}
                  <div className="w-24 sm:w-32 relative" ref={phoneCountryDropdownRef}>
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full justify-between h-10 px-2 sm:px-3 text-xs sm:text-sm border-white/15 bg-white/[0.05] text-white hover:bg-white/10 hover:text-white"
                      onClick={() => setIsPhoneCountryOpen(!isPhoneCountryOpen)}
                      data-testid="button-country-code"
                    >
                      <span className="flex items-center space-x-1">
                        {selectedPhoneCountry ? (
                          <>
                            <span className="text-xs hidden sm:inline">{selectedPhoneCountry.flag}</span>
                            <span className="text-xs">{selectedPhoneCountry.dialCode}</span>
                          </>
                        ) : (
                          <span className="text-xs text-gray-500">Code</span>
                        )}
                      </span>
                    </Button>
                    
                    {isPhoneCountryOpen && (
                      <div className="absolute z-50 w-64 mt-1 bg-[#10264a] border border-white/15 rounded-lg shadow-2xl max-h-60 overflow-hidden">
                        <div className="p-2 border-b border-white/10">
                          <Input
                            type="text"
                            placeholder="Search countries..."
                            value={phoneCountrySearch}
                            onChange={(e) => setPhoneCountrySearch(e.target.value)}
                            className="w-full h-8 border-white/15 bg-white/[0.05] text-white placeholder:text-white/35"
                            data-testid="input-country-search"
                          />
                        </div>
                        <div className="max-h-40 overflow-y-auto">
                          {countries
                            .filter(country => 
                              country.name.toLowerCase().includes(phoneCountrySearch.toLowerCase()) ||
                              (country.dialCode && country.dialCode.includes(phoneCountrySearch))
                            )
                            .map((country) => (
                              <button
                                key={country.code}
                                type="button"
                                className="w-full text-left px-3 py-2 text-white/85 hover:bg-white/10 flex items-center space-x-2 text-xs"
                                onClick={() => {
                                  setSelectedPhoneCountry(country);
                                  form.setValue("countryCode", country.dialCode?.replace(/^\+/, ""));
                                  setIsPhoneCountryOpen(false);
                                  setPhoneCountrySearch("");
                                }}
                                data-testid={`option-country-${country.code}`}
                              >
                                <span>{country.flag}</span>
                                <span>{country.dialCode}</span>
                                <span className="truncate">{country.name}</span>
                              </button>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>
                  
                  {/* Phone Number Input */}
                  <FormField
                    control={form.control}
                    name="phoneNumber"
                    render={({ field }) => (
                      <FormItem className="flex-1">
                        <FormControl>
                          <Input 
                            placeholder="Phone number" 
                            maxLength={10}
                            type="tel"
                            className="border-white/15 bg-white/[0.05] text-white placeholder:text-white/35 hover:border-white/25 focus-visible:border-blue-300 focus-visible:ring-2 focus-visible:ring-blue-400/20"
                            {...field} 
                            data-testid="input-phone-number"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>
              
              <Button 
                type="submit" 
                className="w-full bg-blue-600 text-white font-semibold hover:bg-blue-500" 
                disabled={signupMutation.isPending}
                data-testid="button-create-account"
              >
                {signupMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Creating Account...
                  </>
                ) : (
                  "Create Account"
                )}
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}